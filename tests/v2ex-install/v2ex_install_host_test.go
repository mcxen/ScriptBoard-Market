package main

// Overlay into a disposable v0.3.14 host checkout. No network clients are used.
import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"os"
	"path/filepath"
	"scriptboard/src/internal/community"
	"testing"
)

func TestV2EXReleaseInstall(t *testing.T) {
	dir := os.Getenv("V2EX_WIDGET")
	src, e := os.ReadFile(filepath.Join(dir, "widget.bar"))
	if e != nil {
		t.Fatal(e)
	}
	f := os.Getenv("V2EX_PACKAGE")
	raw, e := os.ReadFile(f)
	if e != nil {
		t.Fatal(e)
	}
	bundle, e := community.OpenComponentPackage(raw)
	if e != nil {
		t.Fatal(e)
	}
	if !bytes.Equal(src, []byte(bundle.Detail.Source)) {
		t.Fatal("source in installable archive differs")
	}
	t.Run("desktop-file-drop", func(t *testing.T) {
		a := newTestApp(t)
		if !a.set.Offline {
			t.Fatal("host must be offline")
		}
		target := ui.NewTester(func() {
			el := ui.Column().Style(style.Width(style.Fill), style.Height(style.Fill))
			a.bindSBADrop(el)
			el.Children(func() { ui.Text("Install") })
		}, 420, 240)
		settle(target)
		if !target.DropFiles(ui.Point{X: 120, Y: 95}, f) {
			t.Fatal("drop ignored")
		}
		settle(target)
		installed, ok := a.installedCommunityScript("v2ex-reader")
		if !ok || installed.SBAPackage == "" || installed.CommunityVersion != "1.0.0" || installed.Source != string(src) {
			t.Fatal("wrong SBA installation")
		}
		if data, e := a.sbaArchive(installed.SBAPackage); e != nil || !bytes.Equal(data, raw) {
			t.Fatal("archive not preserved", e)
		}
	})
	t.Run("offline-market-install", func(t *testing.T) {
		a := newTestApp(t)
		if !a.set.Offline {
			t.Fatal("host must be offline")
		}
		index, e := os.ReadFile(filepath.Join(dir, "..", "..", "index.json"))
		if e != nil {
			t.Fatal(e)
		}
		var list community.IndexResponse
		if e := json.Unmarshal(index, &list); e != nil {
			t.Fatal(e)
		}
		var v community.Widget
		for _, w := range list.Widgets {
			if w.ID == "v2ex-reader" {
				v = w
				break
			}
		}
		sum := sha256.Sum256(src)
		if v.SHA256 != hex.EncodeToString(sum[:]) || v.File != "widget.bar" || v.Kind != "bar" || v.Version != "1.0.0" {
			t.Fatal("invalid market record", v)
		}
		// Real install from already loaded/cached detail, exactly the published source.
		a.comm.detail = &community.WidgetDetail{Manifest: v, Source: string(src)}
		a.installCommunityWidget(v)
		got, ok := a.installedCommunityScript(v.ID)
		if !ok || got.Source != string(src) || got.CommunityVersion != v.Version || !got.IsBar() {
			t.Fatal("market install failed", ok)
		}
	})
}
