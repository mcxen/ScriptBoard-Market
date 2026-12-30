# V2EX reader: offline release checks

All article bodies, replies, avatars and previews in this run are synthetic. No checks contact V2EX. The optional x2ve tests use the upstream project's invented HTML fixtures (MIT); they are not copied into this repository. Verified with ScriptBoard v0.3.14 and x2ve a8f573c658f538546a7849813120769c38844ab2.

## Data and catalog

From the Market checkout:

```sh
X2VE_FIXTURES=/path/to/x2ve/spec/fixtures node --test tests/v2ex-reader-data.test.mjs
node scripts/build-index.mjs --check
```

Omit `X2VE_FIXTURES` to skip the four external-fixture checks. The eight standalone cases use only this component and its local data. Coverage: timezone parsing without inventing missing dates, two overlapping channel or topic reads, duplicate IDs/requests, missing fields, genuinely empty vs unsupported pages, cache limits. Shared fixtures verify the full lists of topic identities and reply floors (not rich-text pixel equivalence).

## Real host: renderer and installation

Use a disposable checkout with its Go modules already available:

```sh
export MARKET=/absolute/path/to/ScriptBoard-Market
export V2EX_WIDGET="$MARKET/widgets/v2ex-reader"
export V2EX_PACKAGE="$(mktemp -d)/v2ex-reader-1.0.2.sba"
cd /absolute/path/to/ScriptBoard  # tag v0.3.14
cp "$MARKET/tests/v2ex_reader_host_test.go" src/internal/barui/
cp "$MARKET/tests/v2ex-install/v2ex_install_host_test.go" src/
export CGO_ENABLED=0 GOPROXY=off
go run ./src/cmd/sba pack -in "$V2EX_WIDGET" -out "$V2EX_PACKAGE" -optimize-previews
go test -count=1 -run '^TestV2EX(MarketReader|NativeMediaAndLayout)$' ./src/internal/barui
go test -count=1 -run '^TestV2EXReleaseInstall$' ./src
```

Optionally set `V2EX_SHOTS` to an existing directory to save native MyGo screenshots (light/dark desktop, tablet, phone, home card and panel). The renderer test supplies a private, in-memory HTTP transport that has no connection to a socket or default network transport. The source runs unchanged, including its actual `fetch`, cache, parse and render paths. The installer test uses a temporary, offline host profile for both the actual file-drop handler and the existing Market's cached-detail installation route.

The tests check click-through from panel to the selected topic, three / two / one-column geometry, a 320 DIP read/return path using the actual Escape key, targeted article refresh (Ctrl/Cmd+R), a real original-link callback, clicking the 820 DIP channel picker and activating its new channel, previous-topic keyboard navigation and keyboard pagination after scrolling all the way to the last reply with static toolbar/footer geometry, cold loading, empty feed, failed refresh with cached content, private/unavailable content, retry, lazy replies, pagination, restart persistence, 429 cooldown and the released provider's exact bytes. No physical device, upstream availability, authenticated features or real account data are part of these checks.

The media regression routes image reads into the same private in-memory transport. It asserts actual RGB pixels for generated avatar, landscape article image and portrait reply image; selected row and toolbar/footer coordinates before/during/after the delayed synthetic selection; 820/320 DIP dark rendering; and late-response isolation. No remote availability is asserted.
