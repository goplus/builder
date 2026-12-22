package tutorial

import (
	"encoding/json"
	"fmt"
	"math"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/goplus/builder/tools/xgoexec"
)

// capabilityCall records one capability call the Lesson program made.
type capabilityCall struct {
	name    string
	request string
}

// capabilityHold lets a test turn a capability into one that suspends until
// released: each arriving call signals started, then blocks until release lets
// one through. It reproduces the real rhythm of presentation waiting on the
// learner and of LLM capabilities waiting on generation.
type capabilityHold struct {
	started chan struct{}
	release chan struct{}
}

// fakeHost stands in for the frontend host: it records the capability calls a
// Lesson makes and answers them with canned responses, which lets a Lesson
// program run under plain go test, outside a Worker or WASM.
//
// This is exactly what lessonProgram.callCapability being a field is for: the
// real bridge only exists under js/wasm, and without that seam the execution
// model and the completion semantics could only be verified by hand in a
// browser.
type fakeHost struct {
	mu        sync.Mutex
	calls     []capabilityCall
	responses map[string]string
	fail      map[string]error
	holds     map[string]*capabilityHold
}

func newFakeHost() *fakeHost {
	return &fakeHost{
		responses: map[string]string{},
		fail:      map[string]error{},
		holds:     map[string]*capabilityHold{},
	}
}

// holdCapability makes every call to name suspend: a signal on started means
// one call arrived and is suspended, and release() lets one call through.
func (p *fakeHost) holdCapability(name string) (started <-chan struct{}, release func()) {
	hold := &capabilityHold{
		started: make(chan struct{}, 16),
		release: make(chan struct{}, 16),
	}
	p.mu.Lock()
	p.holds[name] = hold
	p.mu.Unlock()
	return hold.started, func() { hold.release <- struct{}{} }
}

func (p *fakeHost) call(name string, request, result any) error {
	encoded, err := json.Marshal(request)
	if err != nil {
		return err
	}

	p.mu.Lock()
	p.calls = append(p.calls, capabilityCall{name: name, request: string(encoded)})
	response, hasResponse := p.responses[name]
	failure := p.fail[name]
	hold := p.holds[name]
	p.mu.Unlock()

	if hold != nil {
		hold.started <- struct{}{}
		<-hold.release
	}
	if failure != nil {
		return failure
	}
	if result == nil || !hasResponse {
		return nil
	}
	return json.Unmarshal([]byte(response), result)
}

func (p *fakeHost) names() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	names := make([]string, len(p.calls))
	for i, call := range p.calls {
		names[i] = call.name
	}
	return names
}

func (p *fakeHost) requestOf(name string) (string, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, call := range p.calls {
		if call.name == name {
			return call.request, true
		}
	}
	return "", false
}

// testLesson reproduces by hand the shape XGo generates for a Lesson program:
// the framework's Lesson embedded in a class whose MainEntry carries the code
// the author wrote. Tests pass a closure as MainEntry, so each case registers
// callbacks the way a Lesson would.
type testLesson struct {
	Lesson
	mainEntry func(*testLesson)
}

func (p *testLesson) MainEntry() { p.mainEntry(p) }

// newTestLesson assembles a Lesson program and swaps its capability bridge
// for a fake host.
//
// MainEntry is the only place to swap it: initLesson has just initialized the
// run state, the real bridge included, and Lesson code does not start running
// until MainEntry, which makes this the earliest and only suitable injection
// point.
func newTestLesson(host *fakeHost, mainEntry func(*testLesson)) *testLesson {
	return &testLesson{mainEntry: func(lesson *testLesson) {
		lesson.lessonProgram.callCapability = host.call
		mainEntry(lesson)
	}}
}

// startLesson starts a Lesson program asynchronously and returns the signal
// for its end.
func startLesson(host *fakeHost, mainEntry func(*testLesson)) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		XGot_Lesson_Main(newTestLesson(host, mainEntry))
	}()
	return done
}

// runLesson runs a Lesson program the way the executor does and returns once
// it exits. The timeout fallback turns "the program failed to exit" into a
// test failure rather than a hung go test.
func runLesson(t *testing.T, host *fakeHost, mainEntry func(*testLesson)) {
	t.Helper()
	awaitDone(t, startLesson(host, mainEntry))
}

func awaitDone(t *testing.T, done <-chan struct{}) {
	t.Helper()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("lesson program did not exit")
	}
}

// dispatch delivers an event from the "host" through xgoexec.DispatchEvent,
// the real entry point. The event handlers are registered during package
// initialization (see events.go), so nothing here has to wait or retry.
func dispatch(t *testing.T, name string, payload string) {
	t.Helper()
	if err := xgoexec.DispatchEvent(name, []byte(payload)); err != nil {
		t.Fatalf("dispatch %q: %v", name, err)
	}
}

// resetEventRegistry returns the process-level event entry to its "no program
// yet" state, simulating a freshly started wasm instance whose Lesson program
// has not attached.
func resetEventRegistry() {
	events.registryMu.Lock()
	defer events.registryMu.Unlock()
	events.program, events.pending = nil, nil
}

// await waits for a signal, treating a timeout as a test failure.
func await(t *testing.T, signal <-chan struct{}, what string) {
	t.Helper()
	awaitOne(t, signal, what)
}

// awaitOne waits for a signal carrying a value and returns it, treating a
// timeout as a test failure.
func awaitOne[T any](t *testing.T, signal <-chan T, what string) T {
	t.Helper()
	select {
	case value := <-signal:
		return value
	case <-time.After(5 * time.Second):
		t.Fatalf("timed out waiting for %s", what)
		var zero T
		return zero
	}
}

func TestCompletionEndsTheProgram(t *testing.T) {
	host := newFakeHost()

	runLesson(t, host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			lesson.ShowPrelude__0("Move Lita to Mushroom.")
			lesson.CompleteWith("Nicely done.")
		})
	})

	want := []string{"lesson_showPrelude", "lesson_completeWith"}
	got := lessonCapabilityNames(host)
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("capability calls = %v, want %v", got, want)
	}
	if request, _ := host.requestOf("lesson_completeWith"); request != `{"content":"Nicely done."}` {
		t.Errorf("completeWith request = %s", request)
	}
}

func TestCompletionIsIdempotent(t *testing.T) {
	host := newFakeHost()

	runLesson(t, host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			lesson.Complete()
			// When Lesson code forgets an else, or a queued event triggers the
			// judging callback once more, there must be no second completion:
			// the learner would see two completion dialogs.
			lesson.CompleteWith("second")
		})
	})

	if got, want := fmt.Sprint(lessonCapabilityNames(host)), "[lesson_complete]"; got != want {
		t.Errorf("capability calls = %s, want %s", got, want)
	}
}

func TestRuntimeLogsArriveInOrder(t *testing.T) {
	var logs []string

	runLesson(t, newFakeHost(), func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(log string) {
			logs = append(logs, log)
			if log == "third" {
				lesson.Complete()
			}
		})
		lesson.OnStart(func() {
			dispatch(t, "editor.runtime.log", `{"log":"first"}`)
			dispatch(t, "editor.runtime.log", `{"log":"second"}`)
			dispatch(t, "editor.runtime.log", `{"log":"third"}`)
		})
	})

	if got, want := fmt.Sprint(logs), "[first second third]"; got != want {
		t.Errorf("logs = %s, want %s", got, want)
	}
}

func TestEventsAfterCompletionAreNotDelivered(t *testing.T) {
	var logs []string

	runLesson(t, newFakeHost(), func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(log string) {
			logs = append(logs, log)
			lesson.Complete()
		})
		lesson.OnStart(func() {
			dispatch(t, "editor.runtime.log", `{"log":"reached-target"}`)
			dispatch(t, "editor.runtime.log", `{"log":"stray"}`)
		})
	})

	if got, want := fmt.Sprint(logs), "[reached-target]"; got != want {
		t.Errorf("logs = %s, want %s", got, want)
	}
}

func TestUnsubscribedEventsAreAccepted(t *testing.T) {
	runLesson(t, newFakeHost(), func(lesson *testLesson) {
		lesson.OnStart(func() {
			// The Lesson subscribed to nothing: the host must still be able to
			// dispatch successfully, with the events quietly dropped. The host
			// does not know what the Lesson subscribed to and must not get an
			// error over it.
			dispatch(t, "editor.runtime.start", `null`)
			dispatch(t, "editor.runtime.exit", `{"code":0}`)
			dispatch(t, "copilot.roundComplete", `{"userMessage":"hi","resultMessages":["hello"]}`)
			lesson.Complete()
		})
	})
}

func TestRuntimeExitAndCopilotRoundPayloads(t *testing.T) {
	var exitCode int
	var round CopilotRound
	seen := 0

	runLesson(t, newFakeHost(), func(lesson *testLesson) {
		// The two callbacks are independent and their finishing order is not
		// promised; both run under the execution token, so reading and
		// writing the shared counter is safe. Complete once both have run.
		note := func() {
			seen++
			if seen == 2 {
				lesson.Complete()
			}
		}
		lesson.Editor.Runtime.OnExit(func(code int) {
			exitCode = code
			note()
		})
		lesson.Copilot.OnRoundComplete(func(finished CopilotRound) {
			round = finished
			note()
		})
		lesson.OnStart(func() {
			dispatch(t, "editor.runtime.exit", `{"code":2}`)
			dispatch(t, "copilot.roundComplete", `{"userMessage":"why","resultMessages":["because","ok"]}`)
		})
	})

	if exitCode != 2 {
		t.Errorf("exit code = %d, want 2", exitCode)
	}
	if round.UserMessage != "why" || fmt.Sprint(round.ResultMessages) != "[because ok]" {
		t.Errorf("round = %+v", round)
	}
}

func TestEventQueueOverflowIsReported(t *testing.T) {
	overflow := make(chan error, 1)

	runLesson(t, newFakeHost(), func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(log string) {})
		lesson.OnStart(func() {
			// The start callback holds the execution token throughout, so the
			// onLog run cannot begin, the dispatcher never sees it yield, and
			// the queue only ever fills.
			var err error
			for i := 0; err == nil && i < pendingEventLimit*2; i++ {
				err = xgoexec.DispatchEvent("editor.runtime.log", []byte(`{"log":"flood"}`))
			}
			overflow <- err
			lesson.Complete()
		})
	})

	if err := <-overflow; err == nil {
		t.Error("expected the host to be told the event queue is full")
	}
}

func TestCapabilityFailureStopsTheLesson(t *testing.T) {
	host := newFakeHost()
	host.fail["lesson_showMessage"] = fmt.Errorf("no dialog")

	done := make(chan any, 1)
	go func() {
		defer func() { done <- recover() }()
		XGot_Lesson_Main(newTestLesson(host, func(lesson *testLesson) {
			lesson.OnStart(func() { lesson.ShowMessage__0("hi") })
		}))
	}()

	select {
	case recovered := <-done:
		if recovered == nil {
			t.Error("a failed capability must not be silently ignored")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("lesson program did not exit")
	}
}

// TestLessonsDoNotShareState checks that the run state really is per
// instance: two Lesson instances hold their own callbacks and completion flag
// and do not interfere. That is the property most worth guarding after the
// move from package-level state to instance-level.
func TestLessonsDoNotShareState(t *testing.T) {
	firstHost, secondHost := newFakeHost(), newFakeHost()

	first := newTestLesson(firstHost, func(lesson *testLesson) {
		lesson.OnStart(func() { lesson.ShowMessage__0("first") })
	})
	second := newTestLesson(secondHost, func(lesson *testLesson) {
		lesson.OnStart(func() { lesson.ShowMessage__0("second") })
	})

	// Initialize without running: neither has completed yet, and each one's
	// callbacks are registered only on itself.
	first.initLesson()
	second.initLesson()
	first.lessonProgram.runFrame(newRun(first.MainEntry))
	second.lessonProgram.runFrame(newRun(second.MainEntry))

	for _, reg := range first.lessonProgram.handlerSnapshot().lessonStart {
		first.lessonProgram.runFrame(newRun(func() { reg.handler(struct{}{}) }))
	}
	if !first.lessonProgram.markCompleted() {
		t.Fatal("the first lesson was already completed")
	}
	if second.lessonProgram.isCompleted() {
		t.Error("completing one lesson must not complete another")
	}
	if got, want := fmt.Sprint(firstHost.names()), "[lesson_showMessage]"; got != want {
		t.Errorf("first host calls = %s, want %s", got, want)
	}
	if got := fmt.Sprint(secondHost.names()); got != "[]" {
		t.Errorf("second host received %s, want no calls", got)
	}
}

// TestHandlersAccumulate checks that every handler registered for one event
// takes effect, lesson start included. onXxx in Lesson code is an ordinary
// method call, and writing two handlers for one event is natural — say one per
// judging clue — so silently dropping either would be a hard failure to
// diagnose. spx's event registration accumulates the same way. The handlers
// are independent and their finishing order is not promised, between several
// onStart callbacks too, so the assertion is only that each ran exactly once.
// Completion waits for all four, because completing earlier would let the
// admission check discard the runs that have not started yet.
func TestHandlersAccumulate(t *testing.T) {
	var trace []string

	runLesson(t, newFakeHost(), func(lesson *testLesson) {
		note := func(entry string) {
			trace = append(trace, entry)
			if len(trace) == 4 {
				lesson.Complete()
			}
		}
		lesson.OnStart(func() { note("start-1") })
		lesson.OnStart(func() {
			note("start-2")
			dispatch(t, "editor.runtime.log", `{"log":"hit"}`)
		})
		lesson.Editor.Runtime.OnLog(func(log string) { note("log-A:" + log) })
		lesson.Editor.Runtime.OnLog(func(log string) { note("log-B:" + log) })
	})

	if len(trace) != 4 {
		t.Fatalf("trace = %v, want 4 entries", trace)
	}
	for _, want := range []string{"start-1", "start-2", "log-A:hit", "log-B:hit"} {
		if got := strings.Count(fmt.Sprint(trace), want); got != 1 {
			t.Errorf("trace = %v: %s appears %d times, want exactly once", trace, want, got)
		}
	}
}

// TestLessonStartHandlersRunIndependently checks that lesson start takes the
// same path as other events: while one onStart waits on a presentation
// capability for the learner, another onStart need not wait for it to return.
// Which of the two gets the token first is not promised, but either way the
// second one's signal must arrive before the presentation is released; were
// the start callbacks still running sequentially on the main goroutine, this
// wait would time out.
func TestLessonStartHandlersRunIndependently(t *testing.T) {
	host := newFakeHost()
	preludeShown, releasePrelude := host.holdCapability("lesson_showPrelude")
	otherRan := make(chan struct{}, 1)

	done := startLesson(host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			lesson.ShowPrelude__0("welcome")
			lesson.Complete()
		})
		lesson.OnStart(func() { otherRan <- struct{}{} })
	})

	await(t, preludeShown, "the first onStart to suspend in showPrelude")
	await(t, otherRan, "the second onStart to run while the prelude is still up")
	releasePrelude()
	awaitDone(t, done)
}

// TestCallbackRegisteredDuringRunReceivesEvents checks that a callback
// registered while the Lesson runs, from inside another callback, receives
// events too: an onLog registered late gets the logs dispatched after it. That
// is how an author writes "start judging once the prelude has been read".
// Registration takes the same path at any time, and without that the late
// callback would sit in handlers with nothing ever running it.
func TestCallbackRegisteredDuringRunReceivesEvents(t *testing.T) {
	host := newFakeHost()
	registered := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			lesson.Editor.Runtime.OnLog(func(log string) {
				if log == "hit" {
					lesson.Complete()
				}
			})
			close(registered)
		})
	})

	await(t, registered, "the late onLog registration")
	dispatch(t, "editor.runtime.log", `{"log":"hit"}`)
	awaitDone(t, done)
}

// TestSameEventHandlersRunIndependently checks that the handlers registered
// for one event are independent: while one waits on a waiting capability, the
// other handles the same trigger as usual.
func TestSameEventHandlersRunIndependently(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	otherSeen := make(chan struct{}, 1)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(log string) {
			lesson.Copilot.GenerateText("judge " + log)
			lesson.Complete()
		})
		lesson.Editor.Runtime.OnLog(func(string) {
			otherSeen <- struct{}{}
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"go"}`)
	await(t, generateStarted, "the first handler to suspend in generateText")
	// The first handler is still suspended, so the second must already have
	// handled — or still be able to handle — the same log.
	awaitOne(t, otherSeen, "the second handler to run independently")
	releaseGenerate()
	awaitDone(t, done)
}

// TestWaitingCapabilityYieldsToOtherEvents checks the execution model's
// central promise: while one callback waits on a presentation capability for
// the learner, the callbacks of other events run as usual, and the suspended
// callback reads fresh shared state once it resumes.
func TestWaitingCapabilityYieldsToOtherEvents(t *testing.T) {
	host := newFakeHost()
	messageShown, releaseMessage := host.holdCapability("lesson_showMessage")

	logNum := 0
	logSeen := make(chan struct{}, 16)
	var observed int
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(log string) {
			logNum++
			logSeen <- struct{}{}
		})
		lesson.Copilot.OnRoundComplete(func(CopilotRound) {
			lesson.ShowMessage__0("look at this")
			observed = logNum
			lesson.Complete()
		})
		// xgoexec's event registry is process-level: wait until this Lesson is
		// really running before dispatching, or the event is silently
		// swallowed by a completed program left over from a previous test.
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "copilot.roundComplete", `{"userMessage":"hi","resultMessages":["hello"]}`)
	await(t, messageShown, "showMessage to reach the host")
	// The dialog is still suspended, so the log event must be handled as
	// usual.
	for i := 0; i < 3; i++ {
		dispatch(t, "editor.runtime.log", `{"log":"tick"}`)
	}
	for i := 0; i < 3; i++ {
		await(t, logSeen, "a log callback to run during the dialog")
	}
	releaseMessage()
	awaitDone(t, done)

	if observed != 3 {
		t.Errorf("logNum observed after showMessage = %d, want 3", observed)
	}
}

// TestRunsOfOneCallbackOverlapByDefault checks that runs of one callback may
// overlap: while an earlier run waits on a waiting capability, a later one
// starts and finishes as usual, which is spx's semantics.
func TestRunsOfOneCallbackOverlapByDefault(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	var order []string
	fastDone := make(chan struct{}, 1)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(log string) {
			order = append(order, "begin:"+log)
			if log == "slow" {
				lesson.Copilot.GenerateText("judge")
			}
			order = append(order, "end:"+log)
			if log == "fast" {
				fastDone <- struct{}{}
			}
			if log == "slow" {
				lesson.Complete()
			}
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"slow"}`)
	await(t, generateStarted, "generateText to reach the host")
	dispatch(t, "editor.runtime.log", `{"log":"fast"}`)
	await(t, fastDone, "the second run to finish while the first is suspended")
	releaseGenerate()
	awaitDone(t, done)

	want := "[begin:slow begin:fast end:fast end:slow]"
	if got := fmt.Sprint(order); got != want {
		t.Errorf("order = %s, want %s", got, want)
	}
}

// TestQueuePolicyRunsInOrder checks QueuePolicy: while an earlier run is still
// waiting on a waiting capability, the next one queues and only begins once
// the earlier one ends, so runs finish in the order their triggers arrived.
func TestQueuePolicyRunsInOrder(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	var order []string
	fastBegan := make(chan struct{}, 1)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(QueuePolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			judging.Run(func() {
				order = append(order, "begin:"+log)
				if log == "fast" {
					fastBegan <- struct{}{}
				}
				if log == "slow" {
					lesson.Copilot.GenerateText("judge")
				}
				order = append(order, "end:"+log)
				if log == "fast" {
					lesson.Complete()
				}
			})
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"slow"}`)
	await(t, generateStarted, "generateText to reach the host")
	dispatch(t, "editor.runtime.log", `{"log":"fast"}`)
	select {
	case <-fastBegan:
		t.Fatal("the queued run began while the earlier run was still going")
	case <-time.After(50 * time.Millisecond):
	}
	releaseGenerate()
	awaitDone(t, done)

	want := "[begin:slow end:slow begin:fast end:fast]"
	if got := fmt.Sprint(order); got != want {
		t.Errorf("order = %s, want %s", got, want)
	}
}

// TestQueuePolicyQueuedRunHoldsNothingUp checks that a run waiting its turn
// under QueuePolicy holds nothing up: it is not even a goroutine yet, and the
// other callbacks of the same log are handled as usual meanwhile.
func TestQueuePolicyQueuedRunHoldsNothingUp(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	otherSeen := make(chan string, 4)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(QueuePolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			judging.Run(func() {
				lesson.Copilot.GenerateText("judge " + log)
				if log == "second" {
					lesson.Complete()
				}
			})
		})
		lesson.Editor.Runtime.OnLog(func(log string) { otherSeen <- log })
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"first"}`)
	await(t, generateStarted, "the first run to suspend in generateText")
	dispatch(t, "editor.runtime.log", `{"log":"second"}`)
	// The second run waits in the QueuePolicy queue, so the other callback must
	// already have handled both logs.
	awaitOne(t, otherSeen, "the other callback to see the first log")
	awaitOne(t, otherSeen, "the other callback to see the second log while a run is queued")
	releaseGenerate()
	await(t, generateStarted, "the queued run to proceed once the earlier run ends")
	releaseGenerate()
	awaitDone(t, done)
}

// TestCancelPreviousPolicyEndsTheStaleRun checks that under CancelPreviousPolicy
// a new run cancels the previous run while it waits. The cancelled run skips
// its remaining statements, but both callers resume.
func TestCancelPreviousPolicyEndsTheStaleRun(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	var trace []string
	ready := make(chan struct{})
	callbackDone := make(chan struct{}, 2)

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(CancelPreviousPolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			defer func() { callbackDone <- struct{}{} }()
			judging.Run(func() {
				trace = append(trace, "begin:"+log)
				lesson.Copilot.GenerateText("judge " + log)
				trace = append(trace, "after:"+log)
			})
			trace = append(trace, "caller:"+log)
		})
		lesson.Editor.Runtime.OnExit(func(int) { lesson.Complete() })
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"old"}`)
	await(t, generateStarted, "the old run to suspend in generateText")
	dispatch(t, "editor.runtime.log", `{"log":"new"}`)
	await(t, generateStarted, "the new run to suspend in generateText")
	releaseGenerate()
	releaseGenerate()
	// Either callback can finish first. Completing the lesson too early
	// can interrupt the other callback while it waits in Run.
	for range 2 {
		await(t, callbackDone, "both log callbacks to finish")
	}
	dispatch(t, "editor.runtime.exit", `{"code":0}`)
	awaitDone(t, done)

	got := fmt.Sprint(trace)
	if strings.Contains(got, "after:old") || !strings.Contains(got, "after:new") {
		t.Errorf("trace = %s: the cancelled run must stop at its wait, the new run must finish", got)
	}
	if !strings.Contains(got, "caller:old") || !strings.Contains(got, "caller:new") {
		t.Errorf("trace = %s: both callers must resume even though the old run was cancelled", got)
	}
}

// TestCancelledRunDiscardsPendingResult checks that a cancelled run does not
// fill in the result its wait returned: the struct the author passed to
// generateJSON is left untouched.
func TestCancelledRunDiscardsPendingResult(t *testing.T) {
	type verdict struct {
		Praise string `json:"praise"`
	}
	host := newFakeHost()
	host.responses["copilot_generateJSON"] = `{"praise":"filled"}`
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateJSON")

	oldResult, newResult := &verdict{}, &verdict{}
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(CancelPreviousPolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			judging.Run(func() {
				target := newResult
				if log == "old" {
					target = oldResult
				}
				lesson.Copilot.GenerateJSON("judge "+log, target)
				if log == "new" {
					lesson.Complete()
				}
			})
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"old"}`)
	await(t, generateStarted, "the old run to suspend in generateJSON")
	dispatch(t, "editor.runtime.log", `{"log":"new"}`)
	await(t, generateStarted, "the new run to suspend in generateJSON")
	releaseGenerate()
	releaseGenerate()
	awaitDone(t, done)

	if oldResult.Praise != "" {
		t.Errorf("cancelled run filled its result with %q; the pending result must be discarded", oldResult.Praise)
	}
	if newResult.Praise != "filled" {
		t.Errorf("newResult.Praise = %q, want the generated value", newResult.Praise)
	}
}

// TestSkipPolicyDropsTriggers checks SkipPolicy: while a run is in
// flight a run started by a new trigger never begins and its body does not
// execute, and once the in-flight run ends a new trigger is handled as usual.
func TestSkipPolicyDropsTriggers(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	var trace []string
	seen := make(chan string, 4)
	firstEnded := make(chan struct{}, 1)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(SkipPolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			judging.Run(func() {
				trace = append(trace, "begin:"+log)
				lesson.Copilot.GenerateText("judge " + log)
				trace = append(trace, "end:"+log)
				if log == "first" {
					// The group is released before the run ends and returns
					// the token, so later triggers are no longer skipped.
					firstEnded <- struct{}{}
				}
				if log == "third" {
					lesson.Complete()
				}
			})
		})
		// Registered second, so by the time this callback sees a log the first
		// one has already decided whether to start a run for that same log.
		lesson.Editor.Runtime.OnLog(func(log string) { seen <- log })
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"first"}`)
	await(t, generateStarted, "the first run to suspend in generateText")
	awaitOne(t, seen, "the observer to see the first log")
	dispatch(t, "editor.runtime.log", `{"log":"second"}`)
	awaitOne(t, seen, "the observer to see the second log")
	releaseGenerate()
	await(t, firstEnded, "the first run to end and free the group")
	dispatch(t, "editor.runtime.log", `{"log":"third"}`)
	await(t, generateStarted, "the third run to suspend in generateText")
	releaseGenerate()
	awaitDone(t, done)

	want := "[begin:first end:first begin:third end:third]"
	if got := fmt.Sprint(trace); got != want {
		t.Errorf("trace = %s, want %s", got, want)
	}
}

// TestRunGroupSharedAcrossCallbacks checks that a run group the author creates
// can be shared across events, with runs started after filtering: while the
// judgement started from onLog is in flight the one onExit starts never
// begins, and unrelated logs are unaffected.
func TestRunGroupSharedAcrossCallbacks(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	var trace []string
	exitSeen := make(chan struct{}, 2)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(SkipPolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			if log != "reached" {
				trace = append(trace, "ignored:"+log)
				return
			}
			judging.Run(func() {
				trace = append(trace, "judging:log")
				lesson.Copilot.GenerateText("judge")
				lesson.Complete()
			})
		})
		lesson.Editor.Runtime.OnExit(func(int) {
			judging.Run(func() { trace = append(trace, "judging:exit") })
		})
		lesson.Editor.Runtime.OnExit(func(int) { exitSeen <- struct{}{} })
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"reached"}`)
	await(t, generateStarted, "the log judgement to suspend in generateText")
	dispatch(t, "editor.runtime.log", `{"log":"noise"}`)
	dispatch(t, "editor.runtime.exit", `{"code":0}`)
	await(t, exitSeen, "the exit to be processed while the log judgement is in flight")
	releaseGenerate()
	awaitDone(t, done)

	want := "[judging:log ignored:noise]"
	if got := fmt.Sprint(trace); got != want {
		t.Errorf("trace = %s, want %s", got, want)
	}
}

// TestCancelPreviousPolicyAcrossEvents checks the case run groups exist for: a
// judgement started from one event cancels the one another event started,
// because the group only knows which run holds it, never which callback
// started that run. Here the judgement onRoundComplete starts cancels the one
// a filtered onLog started and that is still waiting.
func TestCancelPreviousPolicyAcrossEvents(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	var trace []string
	ready := make(chan struct{})
	roundDone := make(chan struct{}, 1)

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(CancelPreviousPolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			if log != "reached" {
				return
			}
			judging.Run(func() {
				lesson.Copilot.GenerateText("judge the log")
				trace = append(trace, "after:log")
			})
		})
		lesson.Copilot.OnRoundComplete(func(CopilotRound) {
			judging.Run(func() {
				lesson.Copilot.GenerateText("judge the round")
				trace = append(trace, "after:round")
				roundDone <- struct{}{}
			})
		})
		lesson.Editor.Runtime.OnExit(func(int) { lesson.Complete() })
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"reached"}`)
	await(t, generateStarted, "the log judgement to suspend in generateText")
	dispatch(t, "copilot.roundComplete", `{"userMessage":"hi","resultMessages":["hello"]}`)
	await(t, generateStarted, "the round judgement to suspend in generateText")
	releaseGenerate()
	releaseGenerate()
	await(t, roundDone, "the round judgement to finish")
	dispatch(t, "editor.runtime.exit", `{"code":0}`)
	awaitDone(t, done)

	if got, want := fmt.Sprint(trace), "[after:round]"; got != want {
		t.Errorf("trace = %s, want %s: the round's judgement must cancel the log's", got, want)
	}
}

// TestRunWaitsForTheBody checks the shape of run: the body executes at once,
// the statements after the call execute only once the run has ended, and
// they see what the body assigned, including across a wait inside the body.
func TestRunWaitsForTheBody(t *testing.T) {
	host := newFakeHost()
	host.responses["copilot_generateText"] = `"well done"`

	var trace []string
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(CancelPreviousPolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			verdict := ""
			trace = append(trace, "before")
			judging.Run(func() {
				trace = append(trace, "body")
				verdict, _ = lesson.Copilot.GenerateText("judge " + log)
				trace = append(trace, "body end")
			})
			trace = append(trace, "after:"+verdict)
			lesson.Complete()
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"go"}`)
	awaitDone(t, done)

	if got, want := fmt.Sprint(trace), "[before body body end after:well done]"; got != want {
		t.Errorf("trace = %s, want %s", got, want)
	}
}

// TestRunYieldsToOtherCallbacks checks that a callback waiting in run holds
// nothing else up: the run it started begins before the next callback of the
// same trigger starts, and that callback proceeds while the first one waits.
func TestRunYieldsToOtherCallbacks(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	var trace []string
	nextSeen := make(chan struct{}, 1)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(CancelPreviousPolicy)
		lesson.Editor.Runtime.OnLog(func(string) {
			judging.Run(func() {
				trace = append(trace, "body begins")
				lesson.Copilot.GenerateText("judge")
			})
			trace = append(trace, "starter resumes")
			lesson.Complete()
		})
		lesson.Editor.Runtime.OnLog(func(string) {
			trace = append(trace, "next callback")
			nextSeen <- struct{}{}
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"go"}`)
	await(t, generateStarted, "the started run to suspend in generateText")
	await(t, nextSeen, "the next callback to run while the first waits in run")
	releaseGenerate()
	awaitDone(t, done)

	if got, want := fmt.Sprint(trace), "[body begins next callback starter resumes]"; got != want {
		t.Errorf("trace = %s, want %s", got, want)
	}
}

// TestRunFromARunOfTheSameGroupFails checks that a run of a group starting
// another run of the same group is reported as a Lesson error rather than
// doing something policy-dependent in silence.
func TestRunFromARunOfTheSameGroupFails(t *testing.T) {
	host := newFakeHost()
	done := make(chan any, 1)
	go func() {
		defer func() { done <- recover() }()
		XGot_Lesson_Main(newTestLesson(host, func(lesson *testLesson) {
			judging := lesson.NewRunGroup(QueuePolicy)
			lesson.OnStart(func() {
				judging.Run(func() {
					judging.Run(func() {})
				})
			})
		}))
	}()

	select {
	case recovered := <-done:
		if recovered == nil {
			t.Error("starting a run of a group from a run of the same group must fail the lesson")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("lesson program did not exit")
	}
}

// TestQueuedRunsNeverBeginAfterCompletion checks that a run waiting its turn
// under QueuePolicy when the Lesson completes never begins: completion lets
// the holder finish its remaining statements and drops what is still waiting.
func TestQueuedRunsNeverBeginAfterCompletion(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	var trace []string
	seen := make(chan string, 2)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		judging := lesson.NewRunGroup(QueuePolicy)
		lesson.Editor.Runtime.OnLog(func(log string) {
			judging.Run(func() {
				trace = append(trace, "begin:"+log)
				lesson.Copilot.GenerateText("judge " + log)
				lesson.Complete()
			})
		})
		// Registered second, so once it has seen a log the first callback has
		// already started, or queued, its run for that log.
		lesson.Editor.Runtime.OnLog(func(log string) { seen <- log })
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"first"}`)
	await(t, generateStarted, "the first run to suspend in generateText")
	awaitOne(t, seen, "the observer to see the first log")
	dispatch(t, "editor.runtime.log", `{"log":"second"}`)
	awaitOne(t, seen, "the observer to see the second log, whose run is now queued")
	releaseGenerate()
	awaitDone(t, done)

	if got, want := fmt.Sprint(trace), "[begin:first]"; got != want {
		t.Errorf("trace = %s, want %s: the queued run must never begin", got, want)
	}
}

// TestCallbacksStartInRegistrationOrder checks that within one trigger the
// callbacks start in registration order, the next one starting only once the
// previous reached its first wait, and running as usual while that one stays
// suspended.
func TestCallbacksStartInRegistrationOrder(t *testing.T) {
	host := newFakeHost()
	messageShown, releaseMessage := host.holdCapability("lesson_showMessage")

	var trace []string
	secondRan := make(chan struct{}, 1)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(string) {
			trace = append(trace, "first")
			lesson.ShowMessage__0("look")
		})
		lesson.Editor.Runtime.OnLog(func(string) {
			trace = append(trace, "second")
			secondRan <- struct{}{}
			lesson.Complete()
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"go"}`)
	await(t, messageShown, "the first callback to suspend in showMessage")
	await(t, secondRan, "the second callback to run while the first is suspended")
	releaseMessage()
	awaitDone(t, done)

	if got, want := fmt.Sprint(trace), "[first second]"; got != want {
		t.Errorf("trace = %s, want %s", got, want)
	}
}

// TestPresentationCallsMayOverlap checks that the framework does not
// serialize presentation calls: with two callbacks each showing a dialog, both
// showMessage calls are pending on the host at once, and what to do about the
// overlap is the host capability's policy.
func TestPresentationCallsMayOverlap(t *testing.T) {
	host := newFakeHost()
	messageShown, releaseMessage := host.holdCapability("lesson_showMessage")

	ready := make(chan struct{})
	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnStart(func() {
			lesson.ShowMessage__0("first")
		})
		lesson.Editor.Runtime.OnExit(func(int) {
			lesson.ShowMessage__0("second")
			lesson.Complete()
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.start", `null`)
	dispatch(t, "editor.runtime.exit", `{"code":0}`)
	await(t, messageShown, "the first showMessage to reach the host")
	await(t, messageShown, "the second showMessage to reach the host while the first is open")
	releaseMessage()
	releaseMessage()
	awaitDone(t, done)
}

// TestSlowCapabilitiesRunConcurrently checks that non-presentation waiting
// capabilities can be in flight concurrently: with two callbacks each waiting
// on one LLM generation, both requests are pending on the host at once.
func TestSlowCapabilitiesRunConcurrently(t *testing.T) {
	host := newFakeHost()
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateText")

	ready := make(chan struct{})
	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnStart(func() {
			lesson.Copilot.GenerateText("first")
		})
		lesson.Editor.Runtime.OnExit(func(int) {
			lesson.Copilot.GenerateText("second")
			lesson.Complete()
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.start", `null`)
	dispatch(t, "editor.runtime.exit", `{"code":0}`)
	// Both generateText calls must be suspended on the host: waiting
	// capabilities do not block one another.
	await(t, generateStarted, "the first generateText to reach the host")
	await(t, generateStarted, "the second generateText to reach the host")
	releaseGenerate()
	releaseGenerate()
	awaitDone(t, done)
}

// lessonOutcome starts a Lesson program and returns a channel that receives
// what the program failed with, or nil once it completes.
func lessonOutcome(host *fakeHost, mainEntry func(*testLesson)) <-chan any {
	outcome := make(chan any, 1)
	go func() {
		defer func() { outcome <- recover() }()
		XGot_Lesson_Main(newTestLesson(host, mainEntry))
	}()
	return outcome
}

// TestWaitLetsOtherRunsProceed checks that wait is a waiting point: a trigger
// arriving while a run pauses starts its run at once, not after the pause.
func TestWaitLetsOtherRunsProceed(t *testing.T) {
	host := newFakeHost()
	var order []string
	pausing := make(chan struct{}, 1)
	ready := make(chan struct{})
	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(string) {
			pausing <- struct{}{}
			lesson.Wait(0.2)
			order = append(order, "paused run ended")
		})
		lesson.Editor.Runtime.OnExit(func(int) {
			order = append(order, "exit")
			lesson.Complete()
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.log", `{"log":"x"}`)
	await(t, pausing, "the run to start pausing")
	dispatch(t, "editor.runtime.exit", `{"code":0}`)
	awaitDone(t, done)

	if got, want := fmt.Sprint(order), "[exit paused run ended]"; got != want {
		t.Errorf("order = %s, want %s", got, want)
	}
}

// TestWaitWithoutTimeDoesNotYield checks that wait with zero or negative
// seconds returns at once without releasing the token, as time.Sleep does,
// while a positive wait releases it.
func TestWaitWithoutTimeDoesNotYield(t *testing.T) {
	host := newFakeHost()
	released := func(r *run) bool {
		select {
		case <-r.yielded:
			return true
		default:
			return false
		}
	}
	var releasedEarly, releasedLater bool
	runLesson(t, host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			r := lesson.lessonProgram.current
			lesson.Wait(0)
			lesson.Wait(-1)
			releasedEarly = released(r)
			lesson.Wait(0.001)
			releasedLater = released(r)
			lesson.Complete()
		})
	})

	if releasedEarly {
		t.Error("wait without time released the token")
	}
	if !releasedLater {
		t.Error("wait with time did not release the token")
	}
}

func TestWaitRejectsNaN(t *testing.T) {
	failure := awaitOne(t, lessonOutcome(newFakeHost(), func(lesson *testLesson) {
		lesson.OnStart(func() { lesson.Wait(math.NaN()) })
	}), "the lesson to end")
	if !strings.Contains(fmt.Sprint(failure), "NaN") {
		t.Errorf("failure = %v, want an error about NaN", failure)
	}
}

// TestFrameworkFromLessonGoroutineFailsTheLesson checks that using the
// framework from a goroutine the Lesson started itself fails the Lesson
// instead of touching the token. The call arrives while a run holds the token,
// where releasing it from that goroutine used to hand out a second token.
func TestFrameworkFromLessonGoroutineFailsTheLesson(t *testing.T) {
	starts := map[string]func(func()){
		"go statement":   func(f func()) { go f() },
		"time.AfterFunc": func(f func()) { time.AfterFunc(0, f) },
	}
	// Each ability receives a run group the holding run created, for the
	// abilities that act on one.
	abilities := map[string]func(*testLesson, RunGroup){
		"showMessage":  func(lesson *testLesson, _ RunGroup) { lesson.ShowMessage__0("from a goroutine") },
		"wait":         func(lesson *testLesson, _ RunGroup) { lesson.Wait(0.01) },
		"onLog":        func(lesson *testLesson, _ RunGroup) { lesson.Editor.Runtime.OnLog(func(string) {}) },
		"complete":     func(lesson *testLesson, _ RunGroup) { lesson.Complete() },
		"completeWith": func(lesson *testLesson, _ RunGroup) { lesson.CompleteWith("from a goroutine") },
		"newRunGroup":  func(lesson *testLesson, _ RunGroup) { lesson.NewRunGroup(QueuePolicy) },
		"run":          func(_ *testLesson, judging RunGroup) { judging.Run(func() {}) },
		// An invalid result, so that only refusing the call before deriving
		// the schema keeps the error the same as everywhere else.
		"generateJSON": func(lesson *testLesson, _ RunGroup) {
			var notAStruct int
			lesson.Copilot.GenerateJSON("from a goroutine", &notAStruct)
		},
	}
	for how, start := range starts {
		for name, call := range abilities {
			t.Run(how+"/"+name, func(t *testing.T) {
				returned := make(chan struct{}, 1)
				tokensLeft := make(chan int, 1)
				outcome := lessonOutcome(newFakeHost(), func(lesson *testLesson) {
					lesson.OnStart(func() {
						program := &lesson.lessonProgram
						judging := lesson.NewRunGroup(QueuePolicy)
						start(func() {
							call(lesson, judging)
							returned <- struct{}{}
						})
						// Keep holding the token until the goroutine's call
						// has failed the Lesson.
						for !program.terminated() {
							runtime.Gosched()
						}
						tokensLeft <- len(program.execToken)
					})
				})

				failure := awaitOne(t, outcome, "the lesson to end")
				if !strings.Contains(fmt.Sprint(failure), "goroutine the Lesson started") {
					t.Errorf("failure = %v, want an error about the goroutine", failure)
				}
				if n := awaitOne(t, tokensLeft, "the holding run to finish"); n != 0 {
					t.Error("a goroutine outside the scheduler released a token it never acquired")
				}
				select {
				case <-returned:
					t.Error("the call returned to the goroutine instead of ending it")
				default:
				}
			})
		}
	}
}

// TestFatalDuringCompletionIsReported checks that a fatal error arriving late
// on the completion path is not swallowed: Complete enters the terminal state
// before calling lesson_complete, and if that call fails the program must exit
// with an error rather than be reported as completed.
func TestFatalDuringCompletionIsReported(t *testing.T) {
	host := newFakeHost()
	host.fail["lesson_complete"] = fmt.Errorf("completion rejected")

	done := make(chan any, 1)
	go func() {
		defer func() { done <- recover() }()
		XGot_Lesson_Main(newTestLesson(host, func(lesson *testLesson) {
			lesson.OnStart(func() { lesson.Complete() })
		}))
	}()

	select {
	case recovered := <-done:
		if recovered == nil {
			t.Error("a failed completion capability must not be reported as completed")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("lesson program did not exit")
	}
}

// TestQueuedEventDroppedWhenCompletionWinsTheToken checks the admission check
// that happens after acquiring the token: an event's run is waiting for the
// token when another run completes the Lesson, and the waiting run must then
// give up rather than execute a callback after the Lesson has ended.
func TestQueuedEventDroppedWhenCompletionWinsTheToken(t *testing.T) {
	// This test dispatches from the test goroutine without awaiting a
	// readiness signal, so it first clears the event entry to "no program
	// yet": early dispatches are then buffered and handled once this Lesson
	// is ready, instead of landing on a program left over from a previous
	// test.
	resetEventRegistry()
	host := newFakeHost()
	holding := make(chan struct{})
	proceed := make(chan struct{})
	exitRan := make(chan struct{}, 1)

	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnStart(func() {
			close(holding) // this run holds the token and waits for the test
			<-proceed
			lesson.Complete()
		})
		lesson.Editor.Runtime.OnExit(func(int) {
			exitRan <- struct{}{}
		})
		lesson.OnStart(func() {})
	})

	// Dispatch exit once the runtime.start run holds the token: the exit run
	// is then either already waiting for the token or not yet started by the
	// dispatcher, and in neither case may it execute after completion.
	dispatch(t, "editor.runtime.start", `null`)
	await(t, holding, "the start callback to hold the token")
	dispatch(t, "editor.runtime.exit", `{"code":0}`)
	close(proceed) // the token holder now completes the Lesson and returns the token
	awaitDone(t, done)

	select {
	case <-exitRan:
		t.Error("a callback started after completion despite the admission check")
	default:
	}
}

// TestGenerateJSONDecodesUnderTheToken checks that a waiting call's response
// is filled in while the token is held: when the author shares one struct
// between two callbacks, the other one's writes during the yield do not race
// with the bridge's decoding — this case is mainly guarded by -race — and the
// generated value does end up written.
func TestGenerateJSONDecodesUnderTheToken(t *testing.T) {
	type feedback struct {
		Praise string `json:"praise"`
	}
	host := newFakeHost()
	host.responses["copilot_generateJSON"] = `{"praise":"generated"}`
	generateStarted, releaseGenerate := host.holdCapability("copilot_generateJSON")

	shared := &feedback{}
	touched := make(chan struct{})
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnStart(func() {
			lesson.Copilot.GenerateJSON("judge", shared)
			lesson.Complete()
		})
		lesson.Editor.Runtime.OnLog(func(string) {
			shared.Praise = "poked by another callback"
			touched <- struct{}{}
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.start", `null`)
	await(t, generateStarted, "generateJSON to reach the host")
	// While generation is suspended, the other callback writes the same
	// struct: were decoding not back under the token, this would race.
	dispatch(t, "editor.runtime.log", `{"log":"poke"}`)
	await(t, touched, "the other callback to write the shared struct")
	releaseGenerate()
	awaitDone(t, done)

	if shared.Praise != "generated" {
		t.Errorf("shared.Praise = %q, want the generated value", shared.Praise)
	}
}

// TestCompletionSettlesPendingWait checks that once the host settles a
// waiting call that was in flight at completion, the suspended run executes
// its remaining statements and the program winds down as completed. The
// contract requires the host to settle pending presentation promptly after a
// completion.
func TestCompletionSettlesPendingWait(t *testing.T) {
	host := newFakeHost()
	messageShown, releaseMessage := host.holdCapability("lesson_showMessage")
	resumed := make(chan struct{}, 1)
	ready := make(chan struct{})

	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnStart(func() {
			lesson.ShowMessage__0("still open")
			resumed <- struct{}{}
		})
		lesson.Editor.Runtime.OnExit(func(int) {
			lesson.Complete()
		})
		lesson.OnStart(func() { close(ready) })
	})

	await(t, ready, "the lesson to start")
	dispatch(t, "editor.runtime.start", `null`)
	await(t, messageShown, "showMessage to reach the host")
	dispatch(t, "editor.runtime.exit", `{"code":0}`)
	// The Lesson has completed while showMessage is still suspended; the
	// host settles it as the contract requires.
	releaseMessage()
	awaitDone(t, done)
	await(t, resumed, "the suspended callback to finish its remaining statements")
}

// TestEventsBeforeReadyAreDeliveredInOrder checks that events arriving before
// the program is ready are neither lost nor reordered: the executor's run()
// resolves before the program registers its callbacks, and a dispatch made in
// that window must still be delivered, in arrival order, once the program is
// ready. Dispatching from inside MainEntry before onLog is registered
// reproduces exactly that window; an earlier implementation found no receiver
// for these logs and dropped them silently.
func TestEventsBeforeReadyAreDeliveredInOrder(t *testing.T) {
	var logs []string

	runLesson(t, newFakeHost(), func(lesson *testLesson) {
		dispatch(t, "editor.runtime.log", `{"log":"first"}`)
		dispatch(t, "editor.runtime.log", `{"log":"second"}`)
		lesson.Editor.Runtime.OnLog(func(log string) {
			logs = append(logs, log)
			if log == "third" {
				lesson.Complete()
			}
		})
		dispatch(t, "editor.runtime.log", `{"log":"third"}`)
	})

	if got, want := fmt.Sprint(logs), "[first second third]"; got != want {
		t.Errorf("logs = %s, want %s", got, want)
	}
}

// TestEventsBeforeAnyProgramAreHeld checks that a dispatch made while the
// process has no program yet is buffered too: the host dispatches as soon as
// run() resolves, before the interpreter has reached XGot_Lesson_Main.
func TestEventsBeforeAnyProgramAreHeld(t *testing.T) {
	resetEventRegistry()
	dispatch(t, "editor.runtime.log", `{"log":"early"}`)

	runLesson(t, newFakeHost(), func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(log string) {
			if log == "early" {
				lesson.Complete()
			}
		})
	})
}

// TestPendingEventsAreBounded checks that the buffer is bounded: when the
// host floods a program that never gets going, a dispatch beyond the limit
// fails instead of buffering without end.
func TestPendingEventsAreBounded(t *testing.T) {
	resetEventRegistry()
	t.Cleanup(resetEventRegistry)

	for i := 0; i < pendingEventLimit; i++ {
		if err := xgoexec.DispatchEvent("editor.runtime.log", []byte(`{"log":"x"}`)); err != nil {
			t.Fatalf("dispatch %d: %v", i, err)
		}
	}
	if err := xgoexec.DispatchEvent("editor.runtime.log", []byte(`{"log":"x"}`)); err == nil {
		t.Fatal("a dispatch beyond the pending limit must fail")
	}
}

func lessonCapabilityNames(host *fakeHost) []string {
	var names []string
	for _, name := range host.names() {
		if !strings.HasPrefix(name, "lifecycle_") {
			names = append(names, name)
		}
	}
	return names
}

func TestStartWaitsForHostAndEveryCallbackInitialSegment(t *testing.T) {
	host := newFakeHost()
	hostWaiting, hostReady := host.holdCapability("lifecycle_waitForHostReady")
	filterWaiting, filterApplied := host.holdCapability("editor_codeEditor_filterAPIs")
	messageWaiting, dismissMessage := host.holdCapability("lesson_showMessage")
	startupWaiting, acknowledgeStartup := host.holdCapability("lifecycle_started")
	callbackStarted := make(chan struct{}, 1)
	callbackReturned := make(chan struct{}, 1)
	done := startLesson(host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			callbackStarted <- struct{}{}
			lesson.Editor.CodeEditor.FilterAPIs([]string{"stepTo"})
			lesson.ShowMessage__0("Try this")
		})
		lesson.OnStart(func() {
			lesson.Editor.Ruler.Enable()
			callbackReturned <- struct{}{}
		})
		lesson.Editor.Runtime.OnLog(func(string) { lesson.Complete() })
	})
	await(t, hostWaiting, "Host readiness handshake")
	select {
	case <-callbackStarted:
		t.Fatal("onStart ran before Host readiness")
	default:
	}
	hostReady()
	await(t, filterWaiting, "API configuration acknowledgment")
	select {
	case <-startupWaiting:
		t.Fatal("startup finished before fast configuration was acknowledged")
	default:
	}
	filterApplied()
	await(t, startupWaiting, "all startup callback initial segments")
	await(t, callbackReturned, "second callback returning")
	await(t, messageWaiting, "first callback waiting on the learner")
	// Events may queue during startup, but must not run before initial effects are acknowledged.
	dispatch(t, "editor.runtime.log", `{"log":"complete"}`)
	select {
	case <-done:
		t.Fatal("host event ran before startup effects were acknowledged")
	default:
	}
	acknowledgeStartup()
	dismissMessage()
	awaitDone(t, done)
}

func TestStartupWithoutCallbacksStillNotifiesHost(t *testing.T) {
	host := newFakeHost()
	startupWaiting, acknowledgeStartup := host.holdCapability("lifecycle_started")
	done := startLesson(host, func(lesson *testLesson) {
		lesson.Editor.Runtime.OnLog(func(string) { lesson.Complete() })
	})
	await(t, startupWaiting, "startup without callbacks")
	acknowledgeStartup()
	dispatch(t, "editor.runtime.log", `{"log":"complete"}`)
	awaitDone(t, done)
}

func TestStartupHandshakeFailures(t *testing.T) {
	for _, name := range []string{"lifecycle_waitForHostReady", "lifecycle_started"} {
		t.Run(name, func(t *testing.T) {
			host := newFakeHost()
			host.fail[name] = fmt.Errorf("handshake failed: %s", name)
			ran := false
			defer func() {
				failure := recover()
				if failure == nil || !strings.Contains(fmt.Sprint(failure), name) {
					t.Fatalf("startup failure = %v, want %s", failure, name)
				}
				if ran != (name == "lifecycle_started") {
					t.Fatalf("onStart ran = %v after %s failure", ran, name)
				}
			}()
			XGot_Lesson_Main(newTestLesson(host, func(lesson *testLesson) {
				lesson.OnStart(func() { ran = true })
			}))
		})
	}
}
