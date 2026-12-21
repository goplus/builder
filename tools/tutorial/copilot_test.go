package tutorial

import (
	"fmt"
	"strings"
	"testing"
)

func TestGenerateTextReturnsTheText(t *testing.T) {
	host := newFakeHost()
	host.responses["copilot_generateText"] = `"Nice work"`

	var text string
	var err error
	runLesson(t, host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			text, err = lesson.Copilot.GenerateText("give feedback")
			lesson.Complete()
		})
	})

	if text != "Nice work" || err != nil {
		t.Errorf("GenerateText = %q, %v; want the generated text and no error", text, err)
	}
}

// TestFailedGenerationIsReturnedToTheLesson checks that the Lesson can fall
// back and complete.
func TestFailedGenerationIsReturnedToTheLesson(t *testing.T) {
	host := newFakeHost()
	host.fail["copilot_generateText"] = fmt.Errorf("capability failed: [42900] quota exceeded")

	var err error
	outcome := lessonOutcome(host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			var feedback string
			feedback, err = lesson.Copilot.GenerateText("give feedback")
			if err != nil {
				feedback = "Well done!"
			}
			lesson.CompleteWith(feedback)
		})
	})

	if failure := awaitOne(t, outcome, "the lesson to end"); failure != nil {
		t.Fatalf("lesson failed with %v; a returned generation error must not fail the Lesson", failure)
	}
	if err == nil || !strings.Contains(err.Error(), "quota exceeded") {
		t.Errorf("err = %v, want the host's failure", err)
	}
	if request, _ := host.requestOf("lesson_completeWith"); request != `{"content":"Well done!"}` {
		t.Errorf("completeWith request = %s, want the fallback", request)
	}
}

// TestFailedGenerateJSONLeavesTheResultUntouched puts a decodable field first
// in the undecodable response, so a half-filled result would show.
func TestFailedGenerateJSONLeavesTheResultUntouched(t *testing.T) {
	type review struct {
		Praise string `json:"praise"`
		Score  int    `json:"score"`
	}
	cases := map[string]func(*fakeHost){
		"host failure": func(host *fakeHost) {
			host.fail["copilot_generateJSON"] = fmt.Errorf("capability failed: network error")
		},
		"undecodable response": func(host *fakeHost) {
			host.responses["copilot_generateJSON"] = `{"praise":"generated","score":"high"}`
		},
	}
	for name, setup := range cases {
		t.Run(name, func(t *testing.T) {
			host := newFakeHost()
			setup(host)
			result := review{Praise: "fallback", Score: 1}

			var err error
			outcome := lessonOutcome(host, func(lesson *testLesson) {
				lesson.OnStart(func() {
					err = lesson.Copilot.GenerateJSON("review this", &result)
					lesson.Complete()
				})
			})

			if failure := awaitOne(t, outcome, "the lesson to end"); failure != nil {
				t.Fatalf("lesson failed with %v; a returned generation error must not fail the Lesson", failure)
			}
			if err == nil {
				t.Error("GenerateJSON returned no error")
			}
			if result != (review{Praise: "fallback", Score: 1}) {
				t.Errorf("result = %+v, want the values set beforehand", result)
			}
		})
	}
}

// TestUnhandledGenerationErrors checks that an ignored generateJSON error
// leaves result as it was and the Lesson goes on, and that stopping with the
// error (XGo's expr! panics with it) fails the Lesson.
func TestUnhandledGenerationErrors(t *testing.T) {
	t.Run("ignored", func(t *testing.T) {
		host := newFakeHost()
		host.fail["copilot_generateJSON"] = fmt.Errorf("capability failed: network error")
		var result struct{ Passed bool }

		outcome := lessonOutcome(host, func(lesson *testLesson) {
			lesson.OnStart(func() {
				lesson.Copilot.GenerateJSON("judge this", &result)
				if !result.Passed {
					lesson.ShowMessage__0("Not yet, keep trying.")
				}
				lesson.Complete()
			})
		})

		if failure := awaitOne(t, outcome, "the lesson to end"); failure != nil {
			t.Fatalf("lesson failed with %v", failure)
		}
		if got, want := fmt.Sprint(lessonCapabilityNames(host)), "[copilot_generateJSON lesson_showMessage lesson_complete]"; got != want {
			t.Errorf("capability calls = %s, want %s", got, want)
		}
	})
	t.Run("stopped", func(t *testing.T) {
		host := newFakeHost()
		host.fail["copilot_generateText"] = fmt.Errorf("capability failed: network error")

		outcome := lessonOutcome(host, func(lesson *testLesson) {
			lesson.OnStart(func() {
				text, err := lesson.Copilot.GenerateText("say hi")
				if err != nil {
					panic(err)
				}
				lesson.CompleteWith(text)
			})
		})

		failure := awaitOne(t, outcome, "the lesson to end")
		if !strings.Contains(fmt.Sprint(failure), "generateText: capability failed: network error") {
			t.Errorf("failure = %v, want the generation error", failure)
		}
		if _, called := host.requestOf("lesson_completeWith"); called {
			t.Error("the Lesson went on after stopping with the error")
		}
	})
}

// TestSelfDecodingResultFailsTheLesson also checks that result is left
// untouched.
func TestSelfDecodingResultFailsTheLesson(t *testing.T) {
	host := newFakeHost()
	host.responses["copilot_generateJSON"] = `{"Praise":"generated","Score":5}`
	type review struct {
		Praise string
		Score  grade
	}
	result := review{Praise: "fallback", Score: 1}

	outcome := lessonOutcome(host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			if err := lesson.Copilot.GenerateJSON("review this", &result); err != nil {
				lesson.CompleteWith("fallback")
			}
		})
	})

	if failure := awaitOne(t, outcome, "the lesson to end"); !strings.Contains(fmt.Sprint(failure), "decodes itself") {
		t.Errorf("failure = %v, want the Lesson to fail on a result type with its own decoder", failure)
	}
	if result != (review{Praise: "fallback", Score: 1}) {
		t.Errorf("result = %+v, want it untouched", result)
	}
}

// TestInvalidGenerateJSONResultFailsTheLesson also checks that an unsupported
// result never reaches the host.
func TestInvalidGenerateJSONResultFailsTheLesson(t *testing.T) {
	host := newFakeHost()
	type lowercase struct{ score int }

	outcome := lessonOutcome(host, func(lesson *testLesson) {
		lesson.OnStart(func() {
			if err := lesson.Copilot.GenerateJSON("judge this", &lowercase{}); err != nil {
				lesson.CompleteWith("fallback")
			}
		})
	})

	if failure := awaitOne(t, outcome, "the lesson to end"); failure == nil {
		t.Error("an unsupported result must fail the Lesson")
	}
	if _, called := host.requestOf("copilot_generateJSON"); called {
		t.Error("an unsupported result reached the host")
	}
}
