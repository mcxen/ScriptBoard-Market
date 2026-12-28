# Coolapk Detail: offline regression check

Market source: `widgets/coolapk-reader/widget.bar`. The layout test targets the native
ScriptBoard renderer (validated at fc5d2466a78171d96cf63b601d40f4e99291221f).
It extracts the widget's real render method, presentation helpers and translations;
fixture posts, replies and an embedded local image replace every data or service
operation. Nothing connects to Coolapk and no stored credentials are used.

From a clean disposable ScriptBoard checkout with its Go dependencies available:

```sh
market=/absolute/path/to/ScriptBoard-Market
cp "$market/tests/coolapk_detail_layout_test.go" src/internal/barui/
COOLAPK_WIDGET="$market/widgets/coolapk-reader/widget.bar" GOPROXY=off \
  go test ./src/internal/barui -run '^TestCoolapkOfflineLayout$' -count=1 -v
```

For PNGs, set `COOLAPK_SHOTS` to an existing directory. The nine cases cover tall
and standard desktop windows, short landscape, narrow-screen reading, list/grid
selection and return, initial loading, error and refresh with cached content.
The test scrolls the rendered article to the final reply and checks its bounds.
It does not test a live feed, authentication, media retrieval or a physical device.
