# 保守・回帰テスト手順

## 検証の順序

skill ディレクトリで以下を実行します。

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:browser
```

| テスト | 主な対象 |
|---|---|
| `tests/runner.test.js` | 命令解析、曖昧対象の拒否、誤送信防止、入力値・debug 出力のマスク、stdin |
| `tests/diagnostics.test.js` | 非同期エラー診断、診断タイムアウト、画面情報の省略・フィルタ、逐次結果、JSONレポート |
| `tests/connection.test.js` | 通常CDP・許可付きWebSocketの検出、モード競合、タブ明示選択、曖昧タブの拒否、遷移失敗時の再試行防止 |
| `tests/browser/connection.test.js` | 既存CDPへ再接続、未選択時の誤遷移防止、外部Chromeの維持、接続失敗案内 |
| `tests/version.test.js` | exact バージョンと lock の一致、未導入・不一致時の停止、明示サーバー、新旧 pageId スキーマ |
| `tests/browser/headless.test.js` | 画面なしの CLI で表を照合し、Node.js 22 以降ではダウンロードも検証。正常時・失敗時・ダイアログ待ち・ログ初期化失敗時の終了処理。POSIX 環境では SIGINT・SIGTERM・Ctrl+C 相当の中断時に専用 Chrome だけが終了することも検証 |
| `tests/browser/smoke.test.js` | 実 MCP 初期化・バージョン、画面取得、引用符付き入力、対象フォーム送信、曖昧クリック拒否、画面幅 |

ブラウザテストは表示ありの専用ChromeとヘッドレスChromeの両方でローカル fixture を使います。外部サイトの認証情報は不要です。終了時は MCP を閉じます。通常の Chrome 更新は固定していないため、MCP の固定だけで全実行環境の再現性を保証するものではありません。

macOSのデスクトップで `RUNNER_TEST_FOCUS=1 npm run test:browser` を実行すると、起動・遷移・タブ作成・入力・クリック・タブ切り替え中の前面アプリのPIDを約80ms間隔で取得します。専用ChromeのPIDが一度でも観測された場合は失敗です。実行中はそのウィンドウを手動で選択しないでください。サンプリング間隔より短い切り替えは検出できないことがあります。

Linux の X11 テストでは、専用の仮想画面で作業用の赤い目印を表示し、Chrome の起動直後と再接続してタブを選択した後の2回、両ウィンドウが重なっていることを確認します。入力先は `_NET_ACTIVE_WINDOW`、重なり順は `_NET_CLIENT_LIST_STACKING` で別々に判定します。測定時点の順序を確認するため、起動途中の一瞬の重なりは検出できません。

```sh
# Ubuntu で Chrome、Xvfb、xauth、Openbox、x11-utils、xdo、xfonts-base を導入して実行
xvfb-run -a sh -ec 'openbox & sleep 1; RUNNER_TEST_X11=1 node --test tests/browser/x11.test.js'
```

CI は Node.js 20.19.0 / 22.12.0 / 24.15.0 で構文・Chrome不要テストを実行します。別ジョブで X11 の重なり順と画面なしの CLI を確認します。その他のブラウザテストはローカルで実行してください。

### GNOME Wayland での任意のフォーカス検証

macOS の PID 監視と X11 の CI では GNOME Wayland のフォーカス移動を再現できません。Mac から検証する場合は Linux 実機または VM の GNOME Wayland デスクトップを開き、その中の端末から実行します。Ubuntu では Python 3、PyGObject（`python3-gi`）、GTK 4（`gir1.2-gtk-4.0`）を使います。

```sh
GDK_BACKEND=wayland /usr/bin/python3 tests/browser/wayland-focus.py
```

検証用の GTK ウィンドウが一時的に入力フォーカスを取得します。作業を中断できるときに実行し、終了まで別のウィンドウを操作しないでください。フォーカスを取得できなければ10秒で中止します。取得後に `--headless` でローカル画面を開き、タブ作成・入力・クリック・タブ切り替え・タイトル確認を行います。実行中に GTK の `FOCUSED` 状態が外れた場合は失敗です。このテストの対象は画面なしの場合の入力フォーカスです。表示ありの Chrome の重なり順は測定しません。

## MCP バージョン更新

1. 更新対象の変更履歴と Node.js 要件を確認し、候補の exact バージョンを決める。
2. `npm install --save-exact --ignore-scripts chrome-devtools-mcp@X.Y.Z` で package と lock を一緒に更新する。
3. 上記の全テストを実行する。ブラウザテストの handshake で実際のサーバーバージョンも照合される。
4. 既存 CDP へ接続し、`list tabs` → 明示的な `switch tab` → `expect` → `read page` を確認する。
5. README の固定版・検証環境を更新し、package / lock / テスト変更を同じ PR に含める。

問題があれば package と lock を直前の組み合わせに戻し `npm ci --ignore-scripts` を実行します。`@latest` による回避はしません。

## 障害の切り分け

- 固定版が未導入・不一致: skill ディレクトリで `npm ci --ignore-scripts`。
- 既存Chromeの自動接続失敗: Chrome 144以降のstable版を起動し、`chrome://inspect/#remote-debugging` で設定を有効にして接続確認を許可する。設定変更はユーザーが行う。別Chromeへの自動フォールバックはしない。
- 設定画面で稼働中なのにHTTP 404: Chromeの許可付きモードの可能性がある。`--existing` または `--ws-endpoint ws://127.0.0.1:9222/devtools/browser` を使い、Chromeの接続確認を許可する。
- CDP 接続失敗: 接続 URL とポート、Chrome 実行ファイル、指定した Chrome ログを確認。
- タブ違い: `list tabs` と `switch tab URL` で選択し直す。
- MCP 引数エラー: `--show-tool-schemas` でスキーマを確認。`pageId` は対応ツールにだけ付与される。
- 要素が見えない: 省略件数を確認し `--full` または `--filter` を使用。
- 操作失敗: 元のエラーと診断状態を確認。送信・更新を自動再試行しない。

報告には Node.js / Chrome / MCP のバージョン、実行モード、再現手順、期待値と実結果を記載します。認証情報を含む命令、未加工ページ本文、レポートを公開リポジトリへ添付しないでください。

## 接続モードの手動確認

- 通常Chromeでリモートデバッグを有効にし、`--existing "list tabs"` で接続確認を許可する。
- URL/IDでタブ選択して `title` / `read page` を取得し、接続先と対象タブの表示が一致することを確認する。
- 再実行時に選択なしの `title` が拒否されることを確認する。
- 設定が無効な環境では、接続案内が表示され新しいChromeを起動しないことを確認する。
- 指定なし（既定）と `--isolated` では新規プロファイルを使い、普段のChromeのタブとログイン状態を引き継がないことを確認する。

ブラウザ自動テストは独立したテスト用ChromeのCDP接続を検証します。通常Chromeの接続許可ダイアログは自動テストで代行しないため、autoConnectの成功確認は上記の手動確認で補います。

既定の新規Chromeはrunner終了後も残ります。手動で閉じるまで表示を維持し、再接続には起動時に表示されたCDP URLを使用します。一時プロファイルは自動削除しません。テストが起動したChromeだけはテスト終了時に明示的に終了します。
