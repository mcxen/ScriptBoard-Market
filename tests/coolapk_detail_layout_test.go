package barui

// Run in ScriptBoard's src/internal/barui test package. COOLAPK_WIDGET points
// to the market widget. Only UI helpers and the real render() method are used;
// replace all storage, network, media loading and scheduled work with fixtures.
import (
	"fmt"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"scriptboard/src/internal/bar"
	"strings"
	"testing"
	"time"
)

func TestCoolapkOfflineLayout(t *testing.T) {
	raw, e := os.ReadFile(os.Getenv("COOLAPK_WIDGET"))
	if e != nil {
		t.Fatal(e)
	}
	source := string(raw)
	part := func(a, b string) string {
		x := strings.Index(source, a)
		if x < 0 {
			t.Fatal(a)
		}
		y := strings.Index(source[x:], b)
		if y < 0 {
			t.Fatal(b)
		}
		return source[x : x+y]
	}
	fixture := `
const MODE_KEYS=["hot","news","digital"], MODES={},nav=$ui.createNav("list");
let mode="hot", cookie="", loading=false, lastError="", detailSeq=1, detailScrollEpoch=1, detailViewMode=(SCENE==="grid"?"grid":"list"), replySource="", replyTotal=2, replyHasMore=false, replyLoading=false, replyLoadingMore=false,replyError="",replyNotice="",loginNotice="",deviceNotice="",confirmDeviceReset=false;
const readAuthState=()=>({badge:"游客",badgeTone:"neutral"}),syncManualCookies=()=>{}, triggerLogin=()=>{},refreshFeeds=()=>{},switchMode=()=>{}, compactNum=String,cleanText=String,timeLabel=()=>"今天";
const imgStore={},enqueueImage=()=>{};imgStore[PHOTO]={status:"ok",src:PHOTO};
const feeds=Array.from({length:28},(_,i)=>({id:String(i+1),title:i===0?"城市漫步：周末拍摄手记":"社区话题 "+(i+1),uid:"1",author:"纸飞机",hasOwnTitle:true,isArticle:true,likeNum:27,replyNum:2,readNum:206,picArr:[],dateline:1,articleBlocks:[{type:"text",text:"傍晚的步道安静了下来。这篇记录把图片、文字和讨论放在同一条阅读路径上。"},{type:"image",url:PHOTO,alt:"合成图片",width:400,height:200,aspectRatio:"2:1"},...Array.from({length:9},()=>({type:"text",text:"沿小路向前走时，抬头能看见沿河的树影。我们用一组照片记下这个周末。"}))]}));
const replies=[{id:"r",uid:"2",author:"林间",message:"很喜欢这样的日常记录。",subReplies:[]},{id:"s",uid:"3",author:"杉木",message:"文章末尾标记",subReplies:[]}];
let selectedId=(SCENE==="empty"||SCENE==="grid")?"":"1",detail=(SCENE==="article"||SCENE==="refresh")?feeds[0]:null,detailLoading=SCENE==="loading"||SCENE==="refresh",detailError=SCENE==="error"?"离线示例：正文暂不可用":"",detailNotice="";
const openPost=(id)=>{selectedId=id;detail=feeds.find(f=>f.id===id);$metrix.invalidate()};
`
	render := part("  render(env) {", "\n};\n]]>")
	text := part("const I18N =", "const nav =")
	helpers := part("function feedListItems(", "\nloadStore();")

	for _, tc := range []struct {
		name, scene string
		w, h        int
		dark        bool
	}{
		{"tall-window", "article", 1080, 900, true}, {"desktop", "article", 1080, 640, true}, {"compact", "article", 390, 480, false}, {"mobile-list", "empty", 390, 480, false}, {"mobile-grid", "grid", 360, 480, false}, {"error", "error", 320, 480, true}, {"loading", "loading", 360, 500, true}, {"refresh", "refresh", 390, 540, false}, {"landscape", "article", 760, 390, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			src := `<bar id="coolapk-ui-test" title="Offline" version="1.0.0" protocol-version="0" surfaces="panel,detail" detail-layout="split"><script><![CDATA[` + fmt.Sprintf("const SCENE=%q, PHOTO=%q;", tc.scene, makeTestDataURL(400, 200, color.RGBA{65, 101, 112, 255}, color.RGBA{170, 207, 169, 255})) + text + fixture + helpers + "\nexport default {\n" + render + "\n};\n]]></script></bar>"
			spec, err := bar.Parse(src)
			if err != nil {
				t.Fatal(err)
			}
			inst, err := bar.NewInstance(spec, bar.Options{Offline: true, DataDir: t.TempDir(), Lang: "zh"})
			if err != nil {
				t.Fatal(err)
			}
			defer inst.Close()
			snap := inst.Snapshot()
			if snap.Error != "" || snap.Detail == nil {
				t.Fatalf("render: %s", snap.Error)
			}
			n := snap.Detail
			if n.Type != "Split" {
				t.Fatal(n.Type)
			}
			states := map[string]*ui.ScrollState{}
			th := ThemeFor(tc.dark, false)
			opts := RenderOptions{Width: float32(tc.w), Lang: "zh", Offline: true, ScrollState: func(k string) *ui.ScrollState {
				if states[k] == nil {
					states[k] = ui.NewScrollState()
				}
				return states[k]
			}}
			tt := ui.NewTester(func() {
				ui.Current().DisableAnimations()
				ui.Themed(barUITheme(th)).Style(s.Width(s.Fill), s.Height(s.Fill), s.Background(th.Surface)).Children(func() { RenderNode(n, th, opts) })
			}, float32(tc.w), float32(tc.h))
			tt.SetDark(tc.dark)
			for range 5 {
				tt.Frame()
			}
			if dir := os.Getenv("COOLAPK_SHOTS"); dir != "" {
				f, e := os.Create(filepath.Join(dir, tc.name+".png"))
				if e != nil {
					t.Fatal(e)
				}
				e = png.Encode(f, tt.Image())
				f.Close()
				if e != nil {
					t.Fatal(e)
				}
			}
			back := tt.HasExactText("列表")
			title := "城市漫步：周末拍摄手记"
			if tc.scene == "article" || tc.scene == "refresh" {
				checked := false
				if !tt.HasExactText(title) {
					t.Error("article title missing")
				}
				if tc.w < 700 && !back {
					t.Error("back missing")
				}
				for k, ss := range states {
					if !strings.Contains(k, "article-scroll") {
						continue
					}
					checked = true
					ss.ScrollTo(0, ss.MaxY())
					for range 4 {
						tt.Frame()
					}
					r, ok := tt.Find("文章末尾标记")
					t.Logf("article end: viewport=%dx%d rect=%v found=%t scrollMax=%v", tc.w, tc.h, r, ok, ss.MaxY())
					if !ok || r.Y+r.H > float32(tc.h)+1 || r.Y < 0 || float32(tc.h)-r.Y-r.H > 95 {
						t.Error("final reply is clipped or the pane leaves excess unused height at maximum scroll")
					}
				}
				if !checked {
					t.Error("missing article scroll state")
				}
			}
			if tc.scene == "error" && (!back || !tt.HasExactText("离线示例：正文暂不可用")) {
				t.Error("selected post error hidden behind list")
			}
			if tc.scene == "loading" && (!back || tt.HasExactText("酷安")) {
				t.Error("selected post loading hidden behind list")
			}
			var count func(*bar.Node, string) int
			count = func(p *bar.Node, typ string) int {
				if p == nil {
					return 0
				}
				v := 0
				if p.Type == typ {
					v++
				}
				for _, ch := range p.Children {
					v += count(ch, typ)
				}
				return v
			}
			if tc.scene == "refresh" && count(n.Children[1], "Skeleton") > 0 {
				t.Error("refresh shifted cached article below a skeleton")
			}
			if tc.scene == "article" && count(n.Children[1], "Gallery") != 1 {
				t.Error("missing synthetic article gallery")
			}
			if tc.scene == "loading" && count(n.Children[1], "Skeleton") != 1 {
				t.Error("initial loading should show one skeleton")
			}
			if tc.scene == "empty" || tc.scene == "grid" {
				if !tt.HasExactText(title) {
					t.Error("list hidden")
				}
				var cv *bar.Node
				var walk func(*bar.Node)
				walk = func(p *bar.Node) {
					if p == nil {
						return
					}
					if p.Type == "CollectionView" {
						cv = p
					}
					for _, c := range p.Children {
						walk(c)
					}
				}
				walk(n)
				if cv != nil && tc.scene == "grid" && cv.Props["view"] != "grid" {
					t.Fatal("grid mode not active")
				}
				if cv == nil || cv.OnChangeID == "" {
					t.Fatal("no selectable list")
				}
				next, ok := inst.InvokeActionSyncWithArg(cv.OnChangeID, "2", 2*time.Second)
				if !ok || next.Detail.Props["activeDetail"] != true {
					t.Fatal("selection failed")
				}
				next, ok = inst.InvokeActionSync(next.Detail.OnBackID, 2*time.Second)
				if !ok || next.Detail.Props["activeDetail"] != false {
					t.Fatal("back failed")
				}
			}

		})
	}
}
