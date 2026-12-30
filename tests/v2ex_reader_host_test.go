package barui

// Overlay this test into the v0.3.14 host; no live network, user profile, or
// modification to the widget source. All requests meet an in-memory transport.
import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"html"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"scriptboard/src/internal/bar"
	"strings"
	"sync"
	"testing"
	"time"
)

type vTopic struct {
	ID             int
	Title, Content string
	Member         struct{ Username string }
	Node           struct{ Title string }
	Replies        int
}
type vMock struct {
	Topics     []vTopic
	Paragraphs []string
	Replies    [][2]string
}
type vWire struct {
	mu         sync.Mutex
	routes     map[string]string
	status     map[string]int
	gates      map[string]chan struct{}
	calls      map[string]int
	unexpected []string
}

func (m *vWire) RoundTrip(r *http.Request) (*http.Response, error) {
	m.mu.Lock()
	path := r.URL.RequestURI()
	content, ok := m.routes[path]
	if !ok || r.Method != "GET" || r.URL.Host != "www.v2ex.com" || r.URL.Scheme != "https" {
		m.unexpected = append(m.unexpected, r.Method+" "+r.URL.String())
		m.mu.Unlock()
		return nil, errors.New("not a fixture route")
	}
	m.calls[path]++
	code := m.status[path]
	gate := m.gates[path]
	m.mu.Unlock()
	if gate != nil {
		select {
		case <-gate:
		case <-r.Context().Done():
			return nil, r.Context().Err()
		}
	}
	if code == 0 {
		code = 200
	}
	typ := "text/html; charset=utf-8"
	if strings.HasSuffix(path, ".png") {
		typ = "image/png"
	}
	if strings.Contains(path, ".json") {
		typ = "application/json"
	}
	return &http.Response{StatusCode: code, Status: fmt.Sprintf("%d %s", code, http.StatusText(code)), Request: r, Header: http.Header{"Content-Type": []string{typ}}, Body: io.NopCloser(strings.NewReader(content))}, nil
}
func (m *vWire) count(p string) int   { m.mu.Lock(); defer m.mu.Unlock(); return m.calls[p] }
func (m *vWire) code(p string, k int) { m.mu.Lock(); m.status[p] = k; m.mu.Unlock() }
func (m *vWire) pause(p string) chan struct{} {
	m.mu.Lock()
	defer m.mu.Unlock()
	c := make(chan struct{})
	m.gates[p] = c
	return c
}
func vHTML(t vTopic, parts []string, replies [][2]string, p, pages int) string {
	var b strings.Builder
	fmt.Fprintf(&b, "<div id='Main'><div class='header'><a href='/member/%s'>%s</a><h1>%s</h1></div><div class='topic_content'><div class='markdown_body'>", t.Member.Username, t.Member.Username, html.EscapeString(t.Title))
	for _, x := range parts {
		fmt.Fprintf(&b, "<p>%s</p>", html.EscapeString(x))
	}
	fmt.Fprintf(&b, "</div></div><div id='topic-replies'><input class='page_input' value='%d' max='%d'>", p, pages)
	for i, x := range replies {
		fmt.Fprintf(&b, "<div id='r_%d'><a href='/member/%s'>%s</a><span class='no'>%d</span><div class='reply_content'><p>%s</p></div></div>", (p-1)*100+i+1, x[0], x[0], (p-1)*100+i+1, html.EscapeString(x[1]))
	}
	b.WriteString("</div></div>")
	return b.String()
}
func vKey(n *bar.Node, key string) *bar.Node {
	if n == nil {
		return nil
	}
	if n.Props["key"] == key {
		return n
	}
	for _, c := range n.Children {
		if f := vKey(c, key); f != nil {
			return f
		}
	}
	return nil
}
func vText(n *bar.Node, text string) bool {
	if n == nil {
		return false
	}
	if n.Text == text {
		return true
	}
	for _, v := range n.Props {
		if w, ok := v.(string); ok && w == text {
			return true
		}
	}
	for _, c := range n.Children {
		if vText(c, text) {
			return true
		}
	}
	return false
}
func vWait(t *testing.T, inst *bar.Instance, fn func(bar.Snapshot) bool) bar.Snapshot {
	t.Helper()
	end := time.Now().Add(8 * time.Second)
	for {
		x := inst.Snapshot()
		if x.Error != "" {
			t.Fatal("bar render:", x.Error, x.Logs)
		}
		if fn(x) {
			return x
		}
		if time.Now().After(end) {
			t.Fatalf("timeout; logs %v", x.Logs)
		}
		time.Sleep(10 * time.Millisecond)
	}
}
func vShot(t *testing.T, tt *ui.Tester, name string) {
	t.Helper()
	dir := os.Getenv("V2EX_SHOTS")
	if dir == "" {
		return
	}
	f, e := os.Create(filepath.Join(dir, name+".png"))
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	if e = png.Encode(f, tt.Image()); e != nil {
		t.Fatal(e)
	}
}
func TestV2EXMarketReader(t *testing.T) {
	dir := os.Getenv("V2EX_WIDGET")
	raw, e := os.ReadFile(filepath.Join(dir, "widget.bar"))
	if e != nil {
		t.Fatal(e)
	}
	spec, e := bar.Parse(string(raw))
	if e != nil {
		t.Fatal(e)
	}
	raw, e = os.ReadFile(filepath.Join(dir, "mock.json"))
	if e != nil {
		t.Fatal(e)
	}
	var f vMock
	var data map[string]json.RawMessage
	if e = json.Unmarshal(raw, &f); e != nil {
		t.Fatal(e)
	}
	_ = json.Unmarshal(raw, &data)
	base := "/api/topics/hot.json"
	latest := "/api/topics/latest.json"
	topic := "/t/700001?p=1"
	second := "/t/700002?p=1"
	m := &vWire{routes: map[string]string{base: string(data["topics"]), latest: "[]", "/?tab=tech": "<div id='Main'><div id='Tabs'></div><div class='cell item'><span class='item_title'><a class='topic-link' href='/t/700002#reply7'>技术频道的合成主题</a></span><span class='topic_info'><a class='node' href='/go/hardware'>硬件</a><a href='/member/tideline'>tideline</a></span><a class='count_livid'>7</a></div></div>", topic: vHTML(f.Topics[0], f.Paragraphs, f.Replies, 1, 2), "/t/700001?p=2": vHTML(f.Topics[0], f.Paragraphs, [][2]string{{"lastfolio", "第二页的合成结尾"}}, 2, 2), second: vHTML(f.Topics[1], []string{"另一个主题的独立正文。"}, nil, 1, 1)},
		status: map[string]int{}, gates: map[string]chan struct{}{}, calls: map[string]int{}}
	dirdata := t.TempDir()
	var openMu sync.Mutex
	opened := 0
	orig := ""
	start := func() *bar.Instance {
		instance, e := bar.NewInstance(spec, bar.Options{Lang: "zh", Client: &http.Client{Transport: m}, DataDir: dirdata, OnDetailParams: func(any) bool { openMu.Lock(); defer openMu.Unlock(); opened++; return true }, OnOpenURL: func(s string) { openMu.Lock(); defer openMu.Unlock(); orig = s }})
		if e != nil {
			t.Fatal(e)
		}
		return instance
	}
	inst := start()
	defer func() { inst.Close() }()
	run := func(action string, arg string) {
		t.Helper()
		if action == "" {
			t.Fatal("missing callback")
		}
		var ok bool
		if arg == "" {
			_, ok = inst.InvokeActionSync(action, 2*time.Second)
		} else {
			_, ok = inst.InvokeActionSyncWithArg(action, arg, 2*time.Second)
		}
		if !ok {
			t.Fatal("failed action", action, arg)
		}
	}
	node := func(n *bar.Node, key string) *bar.Node {
		t.Helper()
		x := vKey(n, key)
		if x == nil {
			t.Fatal("no UI key", key)
		}
		return x
	}
	selectFeed := func(id string) { n := node(inst.Snapshot().Detail, "channel-list"); run(n.OnChangeID, id) }
	selectArticle := func(id string) { n := node(inst.Snapshot().Detail, "choose:"+id); run(n.OnClickID, "") }
	tap := func(key string) { run(node(inst.Snapshot().Detail, key).OnClickID, "") }
	wt := func(text string) bar.Snapshot {
		t.Helper()
		return vWait(t, inst, func(x bar.Snapshot) bool { return vText(x.Detail, text) })
	}
	cards := func() bool {
		s := inst.Snapshot()
		items, _ := bar.ParseCollectionItems(node(s.Card, "card-topics").Props["items"])
		return len(items) == 2
	}
	makeUI := func(n *bar.Node, w, h int, dark bool) *ui.Tester {
		th := ThemeFor(dark, false)
		states := map[string]*ui.ScrollState{}
		opts := RenderOptions{Width: float32(w), Lang: "zh", Offline: true, ScrollState: func(k string) *ui.ScrollState {
			if states[k] == nil {
				states[k] = ui.NewScrollState()
			}
			return states[k]
		}, OnAction: func(k string) { run(k, "") }, OnActionArg: func(k string, v any) { run(k, fmt.Sprint(v)) }}
		tt := ui.NewTester(func() {
			ui.Current().DisableAnimations()
			ui.Themed(barUITheme(th)).Style(s.Width(s.Fill), s.Height(s.Fill), s.Background(th.Surface)).Children(func() { RenderNode(n, th, opts) })
		}, float32(w), float32(h))
		tt.SetDark(dark)
		for range 6 {
			tt.Frame()
		}
		return tt
	}
	inst.Refresh()
	vWait(t, inst, func(s bar.Snapshot) bool { return s.Card != nil && cards() })
	if m.count(base) != 1 {
		t.Fatal("initial list fetched", m.count(base), "times")
	}
	// Fast tap from the panel must choose the article before opening detail.
	waitTopic := m.pause(topic)
	panelUI := makeUI(inst.Snapshot().Panel, 352, 370, false)
	if e := panelUI.Click(f.Topics[0].Title); e != nil {
		t.Fatal("could not physically click topic in panel", e)
	}
	vWait(t, inst, func(x bar.Snapshot) bool {
		return node(x.Detail, "reader").Props["activeDetail"] == true && m.count(topic) == 1
	})
	openMu.Lock()
	didOpen := opened
	openMu.Unlock()
	if didOpen != 1 {
		t.Fatal("panel did not open the host's Detail", didOpen)
	}
	close(waitTopic)
	wt(f.Paragraphs[0])
	wt(f.Replies[0][1])

	for _, tc := range []struct {
		key  string
		w, h int
		dark bool
	}{{"desktop-light", 1152, 740, false}, {"desktop-dark", 1152, 740, true}, {"tablet", 820, 640, false}, {"mobile-article", 320, 600, false}, {"mobile-dark", 320, 600, true}} {
		tt := makeUI(inst.Snapshot().Detail, tc.w, tc.h, tc.dark)
		if !tt.HasExactText(f.Topics[0].Title) || !tt.HasExactText(f.Paragraphs[0]) {
			t.Fatal(tc.key, "article unavailable")
		}
		if tc.w >= 990 {
			a, ka := tt.Find("公开阅读 · 无需登录")
			b, kb := tt.Find(f.Topics[1].Title)
			c, kc := tt.Find(f.Paragraphs[0])
			if !ka || !kb || !kc || a.X >= b.X || b.X >= c.X {
				t.Fatalf("bad three-column geometry at %d: %v/%v/%v", tc.w, a, b, c)
			}
		}
		if tc.w == 320 && (!tt.HasExactText("主题列表") || tt.HasExactText(f.Topics[1].Title)) {
			t.Fatal("320px article is not isolated")
		}
		if tc.w == 820 && (!tt.HasExactText(f.Topics[1].Title) || !tt.HasExactText("最热") || tt.HasExactText("公开阅读 · 无需登录")) {
			t.Fatal("two-column tablet fallback failed")
		}
		vShot(t, tt, tc.key)
	}
	vShot(t, makeUI(inst.Snapshot().Panel, 352, 370, false), "panel")
	vShot(t, makeUI(inst.Snapshot().Card, 336, 214, false), "card")
	// The custom wrapping row still uses the real compositor hit target.
	desktop := makeUI(inst.Snapshot().Detail, 1152, 740, false)
	if e := desktop.Click(f.Topics[1].Title); e != nil {
		t.Fatal(e)
	}
	wt("另一个主题的独立正文。")
	desktop = makeUI(inst.Snapshot().Detail, 1152, 740, false)
	desktop.Key(ui.Alt, ui.KeyUp)
	wt(f.Paragraphs[0])
	oldTopic := m.count(topic)
	oldFeed := m.count(base)
	makeUI(inst.Snapshot().Detail, 1152, 740, false).Key(ui.Cmd, ui.KeyR)
	vWait(t, inst, func(x bar.Snapshot) bool {
		n := vKey(x.Detail, "topic-refresh")
		return m.count(topic) == oldTopic+1 && n != nil && n.Props["disabled"] != true
	})
	if m.count(base) != oldFeed {
		t.Fatal("article refresh key also fetched feed")
	}
	// A forced failed refresh must not replace a readable cached page.
	m.code(topic, 503)
	tap("topic-refresh")
	wt("暂时连不上 V2EX。 已保留上次内容。")
	wt(f.Paragraphs[0])
	m.code(topic, 200)
	tap("topic-retry")
	vWait(t, inst, func(s bar.Snapshot) bool {
		r := vKey(s.Detail, "topic-refresh")
		return vKey(s.Detail, "topic-retry") == nil && r != nil && r.Props["disabled"] != true
	})
	tap("more-replies")
	wt(f.Replies[17][1])
	// Scroll a long article to the last reply without moving its toolbar or pager.
	scrolled := makeUI(inst.Snapshot().Detail, 820, 640, false)
	source0, ok := scrolled.Find("查看原帖")
	if !ok {
		t.Fatal("no accessible original action")
	}
	pager0, ok := scrolled.Find("下一页")
	if !ok {
		t.Fatal("no accessible page navigation")
	}
	scrolled.Scroll(ui.Point{X: 560, Y: 300}, 0, 6000)
	scrolled.Advance(250 * time.Millisecond)
	last, ok := scrolled.Find(f.Replies[17][1])
	if !ok || last.Y < source0.Y+source0.H || last.Y+last.H >= pager0.Y {
		t.Fatalf("last reply outside reading viewport: %+v", last)
	}
	source1, _ := scrolled.Find("查看原帖")
	pager1, _ := scrolled.Find("下一页")
	if source0 != source1 || pager0 != pager1 {
		t.Fatalf("reading controls shifted on scroll: %+v → %+v, %+v → %+v", source0, source1, pager0, pager1)
	}
	vShot(t, scrolled, "tablet-scrolled")
	if e := scrolled.Focus("下一页"); e != nil {
		t.Fatal(e)
	}
	scrolled.Key(0, ui.KeyEnter)
	scrolled.Advance(150 * time.Millisecond)
	wt("第二页的合成结尾")
	freshPage := makeUI(inst.Snapshot().Detail, 820, 640, false)
	pageBody, ok := freshPage.Find(f.Paragraphs[0])
	if !ok || pageBody.Y < 44 || pageBody.Y > 300 {
		t.Fatalf("new page did not open at article start: %+v", pageBody)
	}
	tap("prev-page")
	wt(f.Paragraphs[0])
	tap("original")
	openMu.Lock()
	src := orig
	openMu.Unlock()
	if src != "https://www.v2ex.com/t/700001?p=1" {
		t.Fatal("article permalink", src)
	}
	mobile := makeUI(inst.Snapshot().Detail, 320, 600, false)
	mobile.Key(0, ui.KeyEscape)
	vWait(t, inst, func(x bar.Snapshot) bool { return node(x.Detail, "reader").Props["activeDetail"] == false })
	list := makeUI(inst.Snapshot().Detail, 320, 600, false)
	if !list.HasExactText(f.Topics[1].Title) || !list.HasExactText("频道") {
		t.Fatal("mobile back failed")
	}
	vShot(t, list, "mobile-list")
	run(node(inst.Snapshot().Detail, "workspace").OnBackID, "")
	rail := makeUI(inst.Snapshot().Detail, 320, 600, false)
	if !rail.HasExactText("问与答") {
		t.Fatal("mobile channels missing")
	}
	// Two columns used to hide the rail while viewing an article.
	// Open the native picker and choose a different channel without backing out.
	selectArticle("700001")
	wt(f.Paragraphs[0])
	picker := makeUI(inst.Snapshot().Detail, 820, 640, false)
	if e := picker.Click("最热"); e != nil {
		t.Fatal(e)
	}
	picker.Advance(250 * time.Millisecond)
	if e := picker.Click("最新"); e != nil {
		t.Fatal(e)
	}
	vWait(t, inst, func(x bar.Snapshot) bool {
		return m.count(latest) == 1 && !x.Refreshing && node(x.Detail, "detail-topics").Props["loading"] != true
	})
	if !makeUI(inst.Snapshot().Detail, 320, 600, false).HasExactText("这个频道暂时没有主题") {
		t.Fatal("empty state missing")
	}
	selectFeed("tech")
	vWait(t, inst, func(x bar.Snapshot) bool {
		return vKey(x.Detail, "choose:700002") != nil && vText(x.Detail, "技术频道的合成主题")
	})
	m.code(second, 403)
	selectArticle("700002")
	tap("topic-refresh")
	wt("该内容未公开，或已被移除。 已保留上次内容。")
	wt("另一个主题的独立正文。")
	m.code(second, 200)
	tap("topic-retry")
	wt("另一个主题的独立正文。")
	selectFeed("hot")
	prior := m.count(base)
	inst.Close()
	inst = start()
	inst.Refresh()
	vWait(t, inst, func(x bar.Snapshot) bool { return x.Card != nil && cards() })
	if m.count(base) != prior {
		t.Fatal("fresh cache not used on restart")
	}
	m.code(base, 429)
	run(node(inst.Snapshot().Panel, "panel-refresh").OnClickID, "")
	vWait(t, inst, func(x bar.Snapshot) bool {
		return vKey(x.Detail, "feed-retry") != nil
	})
	before := m.count(base)
	run(node(inst.Snapshot().Panel, "panel-refresh").OnClickID, "")
	if m.count(base) != before {
		t.Fatal("429 cooldown ignored")
	}
	if !cards() {
		t.Fatal("stale list cleared")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.unexpected) != 0 {
		t.Fatal("unexpected requests", m.unexpected)
	}
	t.Logf("native fixtures: %v; zero external requests", m.calls)
}

func TestV2EXNativeMediaAndLayout(t *testing.T) {
	raw, e := os.ReadFile(filepath.Join(os.Getenv("V2EX_WIDGET"), "widget.bar"))
	if e != nil {
		t.Fatal(e)
	}
	spec, e := bar.Parse(string(raw))
	if e != nil {
		t.Fatal(e)
	}
	pngColor := func(w, h int, c color.RGBA) string {
		pic := image.NewRGBA(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				pic.SetRGBA(x, y, c)
			}
		}
		var b bytes.Buffer
		if e := png.Encode(&b, pic); e != nil {
			t.Fatal(e)
		}
		return b.String()
	}
	red := color.RGBA{229, 33, 53, 255}
	green := color.RGBA{13, 211, 72, 255}
	blue := color.RGBA{25, 105, 239, 255}
	feedJSON := `[{"id":700001,"title":"第一篇主题","member":{"username":"author","avatar_normal":"https://www.v2ex.com/fixture/avatar.png"},"node":{"title":"设计"},"replies":1},{"id":700002,"title":"第二篇主题","member":{"username":"broken","avatar_normal":"https://www.v2ex.com/fixture/broken.png"},"node":{"title":"设计"}},{"id":700003,"title":"第三篇主题","member":{"username":"missing"},"node":{"title":"设计"}}]`
	first := `<div id="Main"><div class="header"><a href="/member/author">author</a><img class="avatar" src="/fixture/avatar.png"><h1>第一篇主题</h1></div><div class="topic_content"><p>正文之前</p><img src="/fixture/photo.png"><p>正文之后</p></div><div id="r_1"><a href="/member/replier">replier</a><span class="no">1</span><div class="reply_content"><p>回复文字</p><img src="/fixture/reply.png"></div></div></div>`
	second := `<div id="Main"><div class="header"><a href="/member/broken">broken</a><h1>第二篇主题</h1></div><div class="topic_content"><p>第二篇正文</p></div></div>`
	third := `<div id="Main"><div class="header"><a href="/member/missing">missing</a><h1>第三篇主题</h1></div><div class="topic_content"><p>第三篇正文</p></div></div>`
	m := &vWire{routes: map[string]string{"/api/topics/hot.json": feedJSON, "/t/700001?p=1": first, "/t/700002?p=1": second, "/t/700003?p=1": third, "/fixture/avatar.png": pngColor(32, 32, red), "/fixture/photo.png": pngColor(340, 130, green), "/fixture/reply.png": pngColor(100, 310, blue), "/fixture/broken.png": "deliberately broken"}, status: map[string]int{}, gates: map[string]chan struct{}{}, calls: map[string]int{}}
	c := &http.Client{Transport: m}
	inst, e := bar.NewInstance(spec, bar.Options{Lang: "zh", Client: c, DataDir: t.TempDir()})
	if e != nil {
		t.Fatal(e)
	}
	defer inst.Close()
	gate := m.pause("/t/700001?p=1")
	inst.Refresh()
	initial := vWait(t, inst, func(s bar.Snapshot) bool { return vKey(s.Detail, "choose:700003") != nil })
	build := func(n *bar.Node, w, h int, dark bool) *ui.Tester {
		th := ThemeFor(dark, false)
		states := map[string]*ui.ScrollState{}
		opts := RenderOptions{KeyPrefix: fmt.Sprintf("media-%d-%v", w, dark), Width: float32(w), Lang: "zh", ImageClient: c, Offline: false, ScrollState: func(k string) *ui.ScrollState {
			if states[k] == nil {
				states[k] = ui.NewScrollState()
			}
			return states[k]
		}, OnAction: func(k string) { inst.InvokeActionSync(k, 2*time.Second) }, OnActionArg: func(k string, v any) { inst.InvokeActionSyncWithArg(k, v, 2*time.Second) }}
		tt := ui.NewTester(func() {
			ui.Current().DisableAnimations()
			ui.Themed(barUITheme(th)).Style(s.Width(s.Fill), s.Height(s.Fill), s.Background(th.Surface)).Children(func() { RenderNode(n, th, opts) })
		}, float32(w), float32(h))
		tt.SetDark(dark)
		tt.Advance(100 * time.Millisecond)
		return tt
	}
	pixels := func(tt *ui.Tester, c color.RGBA) int {
		img := tt.Image()
		b := img.Bounds()
		n := 0
		for y := b.Min.Y; y < b.Max.Y; y++ {
			for x := b.Min.X; x < b.Max.X; x++ {
				if color.RGBAModel.Convert(img.At(x, y)).(color.RGBA) == c {
					n++
				}
			}
		}
		return n
	}
	awaitPixels := func(tt *ui.Tester, c color.RGBA, min int) {
		t.Helper()
		deadline := time.Now().Add(4 * time.Second)
		for time.Now().Before(deadline) {
			tt.Advance(80 * time.Millisecond)
			if pixels(tt, c) >= min {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("decoded image color %+v was not rendered", c)
	}
	list := build(initial.Detail, 1152, 740, false)
	vShot(t, list, "media-before")
	row0, ok := list.Find("第三篇主题")
	if !ok {
		t.Fatal("initial row missing")
	}
	if e := list.Click("第一篇主题"); e != nil {
		t.Fatal(e)
	}
	loading := vWait(t, inst, func(s bar.Snapshot) bool {
		return vKey(s.Detail, "reader").Props["activeDetail"] == true && m.count("/t/700001?p=1") == 1
	})
	waitUI := build(loading.Detail, 1152, 740, false)
	vShot(t, waitUI, "media-loading")
	row1, _ := waitUI.Find("第三篇主题")
	if row0 != row1 {
		t.Fatalf("unselected row shifted on selection: %+v -> %+v", row0, row1)
	}
	foot0, ok := waitUI.Find("下一页")
	if !ok {
		t.Fatal("footer not reserved during loading")
	}
	head0, ok := waitUI.Find("查看原帖")
	if !ok {
		t.Fatal("header not reserved during loading")
	}
	close(gate)
	loaded := vWait(t, inst, func(s bar.Snapshot) bool { return vText(s.Detail, "正文之后") })
	shown := build(loaded.Detail, 1152, 740, false)
	row2, _ := shown.Find("第三篇主题")
	foot1, _ := shown.Find("下一页")
	head1, _ := shown.Find("查看原帖")
	if row1 != row2 || head0 != head1 || foot0 != foot1 {
		t.Fatalf("response changed fixed region geometry: row %+v %+v header %+v %+v footer %+v %+v", row1, row2, head0, head1, foot0, foot1)
	}
	awaitPixels(shown, red, 400)
	awaitPixels(shown, green, 1500)
	vShot(t, shown, "media-loaded")
	reply := vKey(loaded.Detail, "floor-1")
	if reply == nil {
		t.Fatal("reply missing")
	}
	awaitPixels(build(reply, 320, 300, true), blue, 1500)
	for _, w := range []int{820, 320} {
		tt := build(loaded.Detail, w, 740, true)
		awaitPixels(tt, green, 1200)
		vShot(t, tt, fmt.Sprintf("media-%d-dark", w))
	}
	// Late response of another topic cannot replace the visible selection.
	secondGate := m.pause("/t/700002?p=1")
	if e := shown.Click("第二篇主题"); e != nil {
		t.Fatal(e)
	}
	pending := vWait(t, inst, func(s bar.Snapshot) bool { return m.count("/t/700002?p=1") == 1 })
	if e := build(pending.Detail, 1152, 740, false).Click("第三篇主题"); e != nil {
		t.Fatal(e)
	}
	vWait(t, inst, func(s bar.Snapshot) bool { return vText(s.Detail, "第三篇正文") })
	close(secondGate)
	time.Sleep(60 * time.Millisecond)
	if !vText(inst.Snapshot().Detail, "第三篇正文") || vText(inst.Snapshot().Detail, "第二篇正文") {
		t.Fatal("late response replaced selected article")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.unexpected) != 0 {
		t.Fatal("unexpected image/network route", m.unexpected)
	}
	t.Logf("geometry equal and synthetic RGB pixels verified; routes %v", m.calls)
}
