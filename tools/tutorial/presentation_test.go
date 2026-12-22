package tutorial

import "testing"

func TestPresentationRequests(t *testing.T) {
	for _, tt := range []struct {
		name       string
		call       func(*testLesson)
		capability string
		want       string
	}{
		{"prelude", func(c *testLesson) { c.ShowPrelude__0("A") }, "lesson_showPrelude", `{"messages":["A"],"buttonText":null}`},
		{"prelude action", func(c *testLesson) { c.ShowPrelude__1("A", "Start") }, "lesson_showPrelude", `{"messages":["A"],"buttonText":"Start"}`},
		{"pages", func(c *testLesson) { c.ShowPrelude__2([]string{"A", "B"}) }, "lesson_showPrelude", `{"messages":["A","B"],"buttonText":null}`},
		{"pages action", func(c *testLesson) { c.ShowPrelude__3([]string{"A", "B"}, "Next") }, "lesson_showPrelude", `{"messages":["A","B"],"buttonText":"Next"}`},
		{"message", func(c *testLesson) { c.ShowMessage__0("A") }, "lesson_showMessage", `{"content":"A","buttonText":null}`},
		{"message action", func(c *testLesson) { c.ShowMessage__1("A", "Next") }, "lesson_showMessage", `{"content":"A","buttonText":"Next"}`},
		{"video", func(c *testLesson) { c.ShowVideo__0("intro") }, "lesson_showVideo", `{"videoName":"intro","buttonText":null}`},
		{"video action", func(c *testLesson) { c.ShowVideo__1("intro", "Start") }, "lesson_showVideo", `{"videoName":"intro","buttonText":"Start"}`},
	} {
		t.Run(tt.name, func(t *testing.T) {
			host := newFakeHost()
			runLesson(t, host, func(c *testLesson) { c.OnStart(func() { tt.call(c); c.Complete() }) })
			if got, _ := host.requestOf(tt.capability); got != tt.want {
				t.Fatalf("request = %s, want %s", got, tt.want)
			}
		})
	}
}
