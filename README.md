# Chrome DevTools Runner

Chrome DevTools MCP 経由で Chrome を操作し、画面遷移・入力・表示結果を検証する Codex skill / CLI です。

## 導入

Git、Google Chrome と Node.js `^20.19.0 || ^22.12.0 || >=23`、npm が必要です。検証環境は macOS / Node.js 24.15.0 です。

以下のコマンドでスキルを配置し、依存パッケージをインストールします。

```sh
mkdir -p ~/.codex/skills
cd ~/.codex/skills
git clone https://github.com/KawataniShinya/chrome-devtools-runner.git
cd chrome-devtools-runner
npm ci --ignore-scripts
```

プロジェクト配下に配置した場合は、その skill ディレクトリで実行してください。依存取得時にはネットワーク接続が必要です。通常起動ではローカルに導入した **chrome-devtools-mcp 1.10.1** を使い、自動ダウンロード・自動更新はしません。依存は `package-lock.json` で固定しています。未導入やバージョン不一致は、ブラウザ起動前にエラーになります。

以下のCLI実行例は `~/.codex/skills/chrome-devtools-runner` を作業ディレクトリとしています。別の場所からは `scripts/chrome-devtools-runner.js` を絶対パスで指定してください。ルートの shim は不要です。

## Codexへの依頼方法（プロンプト例）

以下の文章をCodexに送って依頼できます。URLと確認内容は対象に合わせて置き換えてください。CLIのオプションを覚える必要はありません。

| 確認したいChrome | プロンプトでの指定 | 動作 |
|---|---|---|
| 新規Chrome（既定） | 「ブラウザで確認してください」または「新規Chromeで確認してください」 | 新しいプロセス・一時プロファイルで起動。Chrome側の手動設定は不要 |
| 起動済みChrome | **「起動済みChromeで確認してください」** | 既存のChromeへ接続。デバッグ有効化と接続許可が必要 |

表示ありの場合は、確認後もChromeを開いたままにします。新規Chromeは普段のChromeのログイン状態を引き継ぎません。

### 画面表示とフォーカスの指定

既定では、画面を表示したままバックグラウンドで操作します。起動済みのChromeに接続する場合も同じです。

| 依頼の例 | runner の動作 |
|---|---|
| 「ブラウザで確認して」「作業中なのでずっと背面で確認して」 | 新しいウィンドウやタブの作成、操作対象の選択で前面表示を要求しません。 |
| 「画面を表示せずに新規Chromeで確認して」 | `--headless` でウィンドウを開かずに実行し、終了時に専用Chromeを閉じます。 |
| 「Chromeを前面に出して操作して」 | `--foreground` を付け、通常の起動とタブのアクティブ化を要求します。 |

```bash
node scripts/chrome-devtools-runner.js "open http://localhost:3000 then read page"
node scripts/chrome-devtools-runner.js --foreground "open http://localhost:3000 then read page"
node scripts/chrome-devtools-runner.js --headless "open http://localhost:3000 then read page"
```

指定はコマンドごとに有効です。バックグラウンドでは、操作対象と画面上で選択されているタブが異なることがあります。既存のウィンドウの重なり順は変更しません。OSの許可画面、サイトが開く別ウィンドウ、Chromeのバージョンや環境によってはフォーカスが移ることがあります。

**入力フォーカスと重なり順は別です。** 入力先が変わらなくても、Chromeが作業ウィンドウを覆うことがあります。

LinuxのX11環境では、`xprop` と `xdo` があるときに、既定の新規起動で作成した専用Chromeだけを背面へ移すように要求します。Ubuntuでは `sudo apt install x11-utils xdo` で導入できます。対象は起動したプロセスのPIDとウィンドウマネージャーの管理一覧から1つに特定できたウィンドウに限ります。起動直後に一時的に重なることがあります。

macOS、Windows、Wayland、ツールがない環境や対象が一意に特定できない場合は重なり順を制御しません。`--foreground`、既存Chromeへの接続、`--ensure-cdp` でも背面移動は行いません。ウィンドウマネージャーが要求を受け入れない場合も、ブラウザ操作は続行します。

**GNOME Wayland で作業を中断したくない場合**　Ubuntu 26.04.1 LTS と Chrome 159 の組み合わせでは、表示ありの既定起動で作業中のウィンドウから Chrome にキーボードの入力先が移りました。runner は Wayland での既定の新規起動時に注意を表示します。画面を見なくてよい場合は `--headless` を明示してください。環境による自動切り替えは行いません。

`--headless` は新規の専用 Chrome 限定で、`--isolated` と併用できます。`--foreground`、既存ブラウザへの接続、`--ensure-cdp`、カスタム MCP サーバー、永続プロファイルとは併用できません。

- 一連の操作を同じコマンドにまとめてください。終了時には成功・失敗を問わず専用 Chrome を終了し、一時プロファイルを削除します。後からの再接続はできません。ダウンロードしたファイルと `--output` レポートは残ります。
- Ctrl+C（SIGINT）または SIGTERM で中断すると、後続の操作を止め、専用 Chrome の終了を待って一時プロファイルを削除します。`--output` には `status` が `interrupted`、`signal` が `SIGINT`（終了コード 130）または `SIGTERM`（143）として記録されます。送信などの操作を再実行する前に、処理が完了していないか確認してください。
- 確認ダイアログへの応答が決まっている場合は、`click` に続けて `accept dialog` または `dismiss dialog` を指定します。予期しないダイアログで `awaiting-dialog` になった場合、残りの操作は実行されずセッションは終了します。クリックを繰り返す前に処理結果を確認してください。

### 新規Chromeで確認する場合（既定）

Chromeの指定を省略すると、新規Chromeで確認します。

```text
http://localhost:3000/login
上記URLのログイン画面をブラウザで確認してください。
```

新規起動を明示する場合も、次のように依頼できます。

```text
新規Chromeで http://localhost:3000/login を開き、
ID・パスワード入力欄とログインボタンが表示されることを確認してください。
```

スキルの導入が済んでいれば、Chrome側でリモートデバッグを手動設定する必要はありません。

### 起動済みChromeで確認する場合

**使いたいChromeが既に開いていることを、プロンプトで明示してください。** 明示がなければ新規Chromeが使われます。

```text
起動済みChromeで http://localhost:3000/items を開き、
一覧画面が表示されることを確認してください。
```

普段のChromeへ接続する際は、Codexから案内されるデバッグ有効化手順に従い、Chromeの接続確認を許可してください。設定済みであれば、接続先も添えると明確です。

```text
起動済みChromeで http://localhost:3000/items を確認してください。
リモートデバッグは有効です。
Server running at: 127.0.0.1:9222
```

「起動済みChrome」は新しいブラウザプロセスを起動する指定ではなく、既存のChromeに接続する指定です。対象ページのタブがない場合は、そのChrome内で新しいタブを開くことがあります。接続できない場合は設定手順を案内し、別のChromeには自動で切り替えません。詳細は[普段使っているChromeへ接続する](#普段使っているchromeへ接続する)を参照してください。

利用例として、ユーザーが先にログインしたChromeで、そのログイン状態を使って確認を依頼できます。

```text
起動済みChromeで http://localhost:3000/items を開いてください。
このChromeでは私がログイン済みです。
ログイン操作はせず、現在のログイン状態を使って一覧画面を確認してください。
ログイン画面に戻った場合は、私が再ログインするので知らせてください。
```

この流れなら、ID・パスワードをCodexへ渡す必要はありません。セッションが切れた場合はユーザーが再ログインしてから続きを依頼します。

前の確認でCodexが起動し、開いたままにしたChromeを続けて使う場合は、その旨を指定します。接続先が分かる場合は、前回表示された実際の値を添えてください。

```text
前回開いたままにした起動済みChromeで確認を続けてください。
接続先は http://127.0.0.1:<前回表示されたポート番号> です。
http://localhost:3000/items を開き、一覧画面を確認してください。
```

この検証用Chromeには起動時に接続設定が行われているため、動作中であれば手動でデバッグを有効にし直す必要はありません。

## 構成とつながり

このスキルは、Codex 向けの手順書とブラウザ操作用の runner をまとめたものです。runner は外部パッケージの `chrome-devtools-mcp` を別プロセスとして起動し、そのサーバーを通して Chrome を操作します。

```mermaid
flowchart TD
    Codex[Codex：依頼を受けて操作を実行]
    subgraph Skill[このツール：chrome-devtools-runner スキル]
        Guide[SKILL.md：Codex向け手順]
        Runner[runner：命令解析・誤操作防止・結果整理]
        subgraph Dependency[外部依存：npmで導入]
            Server[chrome-devtools-mcp：別プロセス]
        end
        Runner <-->|MCP：標準入力・標準出力| Server
    end
    subgraph Browser[スキルの外部：ブラウザ]
        Chrome[Chrome：ページの表示・実行]
    end
    App[確認対象のWebアプリ]
    Guide -. 手順を提供 .-> Codex
    Codex -->|命令を渡してrunnerを起動| Runner
    Runner -->|操作結果・検証結果| Codex
    Runner -->|CDP：起動時のウィンドウ作成| Chrome
    Server <-->|CDP：ブラウザ操作・情報取得| Chrome
    Chrome <-->|HTTP / HTTPS| App
    style Skill fill:#eef6ff,stroke:#2563eb,stroke-width:3px
    style Dependency fill:#ffffff,stroke:#64748b,stroke-dasharray:5 5
    style Browser fill:#f8fafc,stroke:#64748b,stroke-width:2px
```

**青い枠が、このツール（スキル）の配置範囲です。** Codex と Chrome の間に位置し、命令をブラウザ操作へつなぎ、結果を Codex に返します。Chrome は独立した外部プログラムとして、スキルの枠外に示しています。

枠内の `chrome-devtools-mcp` は、このツール独自の実装ではなく、`node_modules` に導入する外部依存です。点線の枠で区別しています。この図の枠は配置・構成上の区分であり、OSのプロセス境界やセキュリティ境界を示すものではありません。

この図は、この runner を使う場合の構成です。MCP 通信を行うクライアント処理は runner 内に実装しています。MCP と CDP は通信規約であり、それ自体がインストールするプログラムの名称ではありません。

| 構成要素 | 役割・配置 |
|---|---|
| スキル | `SKILL.md`、runner、手順書、テストなどの一式。Codex が実行方法を判断するための情報と実行手段を提供します。 |
| Codex | ユーザーの依頼とスキルの手順から操作命令を組み立て、runner の結果を確認して報告します。 |
| runner | `scripts/chrome-devtools-runner.js`。命令解析、対象の特定、曖昧な操作の拒否、入力値のマスク、結果出力を担当します。 |
| Node.js | runner と MCP サーバーの JavaScript を実行する環境です。別途インストールします。 |
| npm | MCP サーバーをパッケージとして取得するためのツールです。通常の runner 起動時に再ダウンロードするものではありません。 |
| MCP | Model Context Protocol。runner がサーバーのツールを呼び出し、結果を受け取る通信規約です。この構成では標準入力・標準出力を使います。 |
| chrome-devtools-mcp | npm パッケージとして配布される MCP サーバープログラム。スキル配下の `node_modules` に導入し、runner とは別プロセスで起動します。 |
| CDP | Chrome DevTools Protocol。タブ操作、JavaScript 実行、画面情報取得などを外部から行うために Chrome が提供する通信規約です。 |
| Chrome | 実際にページを表示・実行するブラウザです。MCP サーバーは Chrome に内蔵されていません。 |
| 確認対象のWebアプリ | Chrome がアクセスするアプリケーション。ローカル環境でもリモート環境でも確認できます。 |

### 導入時の流れとバージョン固定

`chrome-devtools-mcp` は、このスキルで利用するためにダウンロードする外部プログラムです。runner がライブラリの関数を直接呼ぶ形式ではなく、インストール済みのサーバーを起動して通信します。

```mermaid
flowchart TD
    Manifest[package.json：MCPサーバーを1.10.1に指定] --> Install[npm ci --ignore-scripts]
    Lock[package-lock.json：取得対象・整合性情報を固定] --> Install
    Registry[npmレジストリ：パッケージ配布元] -->|パッケージを取得| Install
    Install --> Modules[node_modules/chrome-devtools-mcp に配置]
    Modules --> Launch[実行時にrunnerがローカルのサーバーを起動]
```

```text
chrome-devtools-runner/
├── SKILL.md                         # Codex向けの手順
├── README.md                        # 構成・導入・操作方法
├── scripts/chrome-devtools-runner.js # runnerとMCPクライアント処理
├── package.json                     # 使用する依存パッケージのバージョン
├── package-lock.json                # インストール内容の固定
└── node_modules/                    # npm ciで生成。Git管理対象外
    ├── chrome-devtools-mcp/          # 外部のMCPサーバープログラム
    └── ws/                           # 起動時にCDPへ接続するWebSocketクライアント
```

以前の `npx -y chrome-devtools-mcp@latest` では、実行時期によって別のバージョンが使われる可能性がありました。現在は検証済みの **1.10.1** を使用し、サーバー更新による引数・返却形式の予期しない変化を防ぎます。更新するときは package と lock を一緒に変更し、回帰テストで確認します。

MCP サーバーと、バックグラウンド起動用の `ws` を固定しています。更新時は `npm ci --ignore-scripts` を実行してください。Chrome 本体は固定せず、Node.js は対応バージョン範囲を指定しています。実行環境全体を完全に固定するものではありません。明示的に `--server-command` などでサーバーを差し替えた場合は、MCP の固定チェックを省略します。

### 実行時の流れ

```mermaid
sequenceDiagram
    participant C as Codex
    box rgb(238, 246, 255) このツール：スキル
        participant R as runner
        participant M as MCPサーバー（外部依存）
    end
    participant B as Chrome（スキル外部）
    C->>R: 命令を渡して起動
    R->>R: 命令解析・固定版の導入確認
    Note over R,B: 接続モードに応じてChromeを起動、または既存Chromeへ接続
    R->>M: ローカルのサーバーを別プロセスで起動
    R->>M: MCP初期化・利用可能ツールの取得
    loop 操作・検証ごと
        R->>M: MCPツール呼び出し
        M->>B: CDPで操作・状態取得
        B-->>M: ページ情報・操作結果
        M-->>R: MCPの応答
        R-->>C: 整理した結果を順次出力
    end
    R->>M: 終了時にサーバーとの接続を閉じる
```

1つの命令で、対象の検索・操作・結果確認のために複数回のツール呼び出しが発生することがあります。エラー時は後続の命令を停止し、取得できた診断情報を返します。

`http://127.0.0.1:9222` は、既存 CDP モードなどで使う **Chrome の操作用接続先**です。`http://localhost:3000/login` などの **確認対象ページのURL**とは用途が異なります。既存Chromeの自動接続モードと独立Chromeモードでは、利用者がこのポートを指定する必要はありません。各モードで誰が Chrome を起動するかは、次の「ブラウザ接続」を参照してください。

## ブラウザ接続

**既定は一時プロファイルの新規Chromeです。** 手動でデバッグを有効化する必要はなく、必要な起動設定をツールが指定します。普段のChromeは、明示的に `--existing` などを指定した場合だけ利用します。既存Chromeへの接続に失敗しても、別のChromeを自動で起動しません。

| モード | 指定 | 接続・起動の動作 |
|---|---|---|
| 既存Chrome | `--existing` | 標準CDP接続先を確認し、利用できなければMCPの `--autoConnect` でChrome stableを検出 |
| 既存CDP | `--browser-url http://127.0.0.1:9222` | 指定したCDP接続先へ接続。新しいChromeは起動しない |
| WebSocket指定 | `--ws-endpoint ws://127.0.0.1:9222/devtools/browser` | 指定したブラウザWebSocketへ接続。Chrome側の接続許可は維持 |
| 画面なし | `--headless` | 一時プロファイルで新規Chromeを起動し、終了時に閉じる |
| 独立Chrome（既定） | 指定なし、または `--isolated` | runnerが一時プロファイルの新規Chromeを起動し、終了後も残す。普段のログイン状態は引き継がない |
| CDP起動補助（従来互換） | `--ensure-cdp` | 指定CDPに接続し、接続できなければChromeを起動 |

```mermaid
flowchart TD
    Start[接続方法を選択] --> Existing[明示指定：--existing]
    Start --> Endpoint[--browser-url]
    Start --> Isolated[既定 / --isolated]
    Start --> Headless[--headless / 画面なし・終了時に閉じる]
    Headless --> Check
    Existing --> Probe[標準CDP接続先を確認]
    Probe --> Auto[通常CDP / 許可付きWebSocket / MCP autoConnectを選択]
    Endpoint --> CDP[指定CDPへ接続]
    Auto --> Result{接続成功？}
    CDP --> Result
    Result -->|成功| Tabs[タブ一覧表示 → URLまたはIDで明示選択]
    Result -->|失敗| Stop[設定案内を表示して停止]
    Isolated --> New[新規Chromeを起動・終了後もウィンドウを維持]
    Tabs --> Check[操作・表示結果の検証]
    New --> Check
```

### 普段使っているChromeへ接続する

ユーザーが既存Chromeでの確認を明示した場合に利用します。実行前に、以下のデバッグ有効化と接続許可の手順を案内してください。

1. Chrome 144以降のstable版を起動する。
2. Chromeで `chrome://inspect/#remote-debugging` を開き、リモートデバッグを有効にする。
3. runnerを実行し、Chromeに接続確認が表示された場合は許可する。

```sh
node scripts/chrome-devtools-runner.js --existing "list tabs"
node scripts/chrome-devtools-runner.js --existing "switch tab http://localhost:3000/login then read page"
```

`--existing` は既定で `127.0.0.1:9222` の `/json/version` を確認します。通常CDPならHTTP接続先を使い、ローカル接続先が404を返す場合はChromeの許可付きモードとして `/devtools/browser` のWebSocketで接続を試みます。検出できなければMCPの `--autoConnect` を使用します。ポートを変えている場合は `--cdp-port`、接続先が分かる場合は `--browser-url` または `--ws-endpoint` を指定できます。接続要求が拒否・失敗した後に別方式で再試行することはありません。

Chromeの設定画面でサーバー稼働中と表示されていても、許可付きモードではHTTPの情報取得が404になる場合があります。これは設定不備とは限りません。`--existing` または明示的な `--ws-endpoint` を利用してください。許可付きWebSocketはChromeの承認処理を経由します（[Chromium実装](https://chromium.googlesource.com/chromium/src/+/main/content/browser/devtools/devtools_http_handler.cc)）。

設定はrunnerから変更しません。Chromeが起動していない・設定が無効・接続が許可されない場合は停止して確認箇所を案内します。Chromeによっては接続のたびに確認が必要です。詳細は [Chrome公式の接続説明](https://developer.chrome.com/blog/chrome-devtools-mcp-debug-your-browser-session?hl=ja) を参照してください。

### 接続先と操作対象を確認する

起動時に `[browser] mode=... target=...` を出力します。既存Chromeでは実際のタブ一覧も表示し、runnerの操作対象は未選択で開始します。一覧の `*` はブラウザ側の選択状態であり、runnerが操作を許可した対象という意味ではありません。

既存Chromeでは、読み取り・入力・遷移などの前に **`switch tab <完全なURLまたは数値ID>`** が必要です。URLが複数タブに一致する場合は停止するため、タブIDを指定してください。`current` / `first` / `last` やURLの部分一致では選択できません。選択結果にはタブID・タイトル・URLを表示します。

```sh
node scripts/chrome-devtools-runner.js --browser-url http://127.0.0.1:9222 "list tabs then switch tab 1 then read page"
```

既存のChromeへの接続時、`switch tab` は操作対象のタブを選択します。既定ではこの選択でChromeを前面に出す要求は送りません。再接続時は毎回明示選択が必要です。`new tab URL` で作成した場合も、その後に `list tabs` と `switch tab` で対象を選択します。タブを閉じた後は、次の操作前に選択し直してください。選択したタブへの遷移が失敗しても、別タブに切り替えて再試行しません。

### 独立したChromeを使う

```sh
node scripts/chrome-devtools-runner.js --isolated "open http://localhost:3000/login then read page"
```

新規検証や既存のログイン状態を使わない確認向けです。表示ありの既定動作では、runnerがChromeを別プロセスで起動し、確認終了後もウィンドウを残します。閉じる場合はChromeのウィンドウを手動で閉じてください。再接続には出力された `--browser-url` と明示的なタブ選択を使用できます。一時プロファイルは再接続用に残し、自動削除しません。`--existing` / `--isolated` は併用できず、`--isolated` と `--browser-url` / `--ws-endpoint`、明示モードと `--ensure-cdp` / カスタムサーバー指定 / 永続プロファイル指定も併用できません。

バックグラウンド起動時は `--no-startup-window` でChromeを起動し、CDPの `Target.createTarget` で表示用ウィンドウを1つ作成します（`newWindow: true`、`background: true`、`focus: false`）。作成に失敗した場合は停止します。既存Chromeへの接続時はこの起動処理を行いません。

### 従来のCDP起動補助

`--ensure-cdp` は従来どおり利用できます。新規起動時は一時プロファイルを使い、Chromeはrunner終了後も残ります。状態を保存する場合は `--chrome-user-data-dir PATH --reuse-chrome-profile` を指定します。このモードには既存モードのタブ明示選択制約を適用しないため、既存ブラウザの確認には `--existing` または `--browser-url` を優先してください。

**指定なし実行は新規プロセス・一時プロファイルで起動します。** 普段のChromeの設定変更は不要です。Node.js・Chromeの導入と、スキルの `npm ci --ignore-scripts` は必要です。明示的な `--server-command` / `MCP_SERVER_COMMAND` は従来どおりそのコマンドで接続・起動し、新しいモードの制約対象外です。

## 操作と検証

命令は `then`、`and`、`、` で連結できます。空白を含む対象名や区切り語を含む値は引用符で囲みます。引用符内の引用符とバックスラッシュはバックスラッシュでエスケープします。

```sh
node scripts/chrome-devtools-runner.js --isolated 'open http://localhost:3000 then type "Login ID" "bread and butter、東京" then submit form #login then wait url /dashboard then expect text Dashboard'
node scripts/chrome-devtools-runner.js --existing 'switch tab http://localhost:3000 then set viewport mobile then read viewport then snapshot'
```

| 種類 | 命令例 |
|---|---|
| 遷移 | `open URL`, `back`, `forward`, `reload` |
| タブ | `new tab URL`, `list tabs`, `switch tab URL`, `close tab ID` |
| 操作 | `click 保存`, `type "Login ID" "value"`, `submit form #login`, `press Enter` |
| 取得 | `title`, `read page`, `snapshot` |
| 待機・検証 | `wait text`, `wait url /path`, `wait text gone Loading`, `expect text 完了`, `expect url /path`, `expect title タイトル` |
| 画面幅 | `set viewport mobile`, `set viewport 1280x720`, `read viewport` |
| ダイアログ | `accept dialog`, `dismiss dialog` |
| 表の照合 | `table {"name":"注文一覧","where":{"注文番号":"42"},"columns":["状態"],"one":true}` |
| ファイル | `upload "登録用CSV" "/tmp/test.csv"`, `download "CSV出力"` |
| JavaScript | `eval () => document.title` |

ラベルが複数に一致した場合は停止します。新しい snapshot の `uid:<ID>` や一意な CSS セレクタで対象を特定してください。`submit` はフォーカス中のフォーム、またはページ内で唯一のフォームを対象とします。明示した対象が存在しない・複数ある・入力検証に失敗する場合、別のフォームへフォールバックしません。

クリック成功だけでは遷移成功の証明にはなりません。`wait` / `expect` で結果を確認してください。新しいタブが開いた場合は `list tabs` → `switch tab` → 検証の順に操作します。

## 表の照合

`table` は表示中の HTML 表を読み、件数とセルの情報を JSON で返します。画面全体の `expect text` では区別できない新旧の履歴や、同じ文言のボタンと文字列を確認できます。

```sh
node scripts/chrome-devtools-runner.js 'open http://localhost:3000/history then wait 成功 then table {"name":"テスト","where":{"詳細":"旧"},"columns":["結果","操作"],"one":true}'
```

- `name` は caption、aria-label、aria-labelledby、親の region・tabpanel のラベル、表またはその親の直前にある見出しや単純なテキスト要素に一致させます。コンテナ内の表示中の表が1つなら、ページ送りや検索フォームを挟んで前方の見出しも探します。別の表を越えて探索しません。省略時は表示中の表が1つの場合のみ選択します。対象を特定できないときは候補を返します。
- `where` は列名と文字列値の組をすべて満たす行に絞ります。空白を正規化して完全一致で比較します。省略時は全表示行が対象です。
- `columns` は取得する列です。省略時は名前のある表示列を取得し、選択欄などの無名列は除外します。除外した列の位置を `skippedUnnamedColumns` に返します（非表示列も含めて左から1始まり）。同名の列は自動選択しません。空配列なら件数のみです。各セルには `text` と `buttons` があり、各ボタンは `name` と `enabled` を返します。有効性は disabled、aria-disabled、inert で判定します。実際にクリックできるかは別途確認してください。
- `count` は一致件数です。`one:true` は0件・複数件で失敗します。`rows` の上限は100件で、省略時には `truncated:true` を返します。結果の正しさは各テストの期待値と照合してください。
- `scope: "rendered-rows-only"` は現在描画されている行のみを示します。ページ送りやスクロールは行いません。見出しとデータ行の列数と表示位置を、非表示列を含めた元の位置で確認します。表示位置が異なる行、複数段見出し、下記の案内行以外の結合セルはエラーになります。
- 空の `tbody` はそのまま0件になります。結合セルの案内行を0件として扱うには、例のように画面上の文言を指定します。

```text
table {"name":"在庫一覧","columns":[],"emptyText":"該当する商品はありません"}
```

`emptyText` は表示中のデータ行が1行で、`tbody` 内の1つの `td` が全列（2列以上）にまたがり、空白を正規化した文字列が完全一致する場合に適用します。先頭が無名の表示列で、見出しに表示中のチェックボックスがある場合に限り、その1列を除いた幅（2列以上）も認めます。例えば選択欄とデータ16列の表では、案内行の `colspan` は17または16です。結果には一致した `emptyText` を含めます。指定がない場合や読み込み中など別の文言の場合、結合行はエラーになります。`one:true` は0件でも失敗します。

## ファイル操作

- `upload "登録用CSV" "/tmp/test.csv"` は snapshot 上のボタン名が完全一致するファイル入力欄、または `uid:<ID>` にファイルを1件設定し、選択後のファイル名を `selected` に返します。ブラウザと runner が同じローカルファイルを参照でき、MCP が許可した場所を使ってください。試験用ファイルには OS の一時ディレクトリが使えます。
- runner は送信ボタンを押しません。選択時に自動送信する画面もあります。選択確認に失敗しても再送前に画面を確認し、登録・拒否の結果は別途検証してください。
- `download "CSV出力"` はクリック前に監視を開始し、完了後に提案ファイル名 `name`、実際の保存先 `path`、バイト数 `bytes` を返します。操作ごとに OS の一時ディレクトリ内の専用フォルダへ一意の ID で保存します。検査後は不要なファイルを削除してください。
- ダウンロードは Node.js 22 以降の標準 WebSocket と、新規の専用 Chrome が必要です。同一 URL のタブが複数ある場合はクリック前に停止します。メインフレームから1件ずつ取得し、他のダウンロードを並行させないでください。既存 Chrome への再接続や iframe、新しいタブでの取得は対象外です。
- 30秒の待機超過は `DOWNLOAD_TIMEOUT`、Chrome のキャンセル通知は `DOWNLOAD_CANCELED`、完了通知後のファイル欠落は `DOWNLOAD_SAVE_FAILED` です。Chrome がキャンセルとして通知した失敗の詳細原因は特定できません。タイムアウト後に保存が続くことがあります。

## 秘密値と出力

認証情報はコマンド引数やシェル履歴に埋め込まず、信頼できる入力元から `--stdin` に渡してください。標準入力と命令引数は併用できません。

```sh
node scripts/chrome-devtools-runner.js --isolated --stdin
```

全入力値を操作要約から除外し、同じ実行中に出力へ現れた入力値もマスクします。`--debug` は MCP の生ペイロード・標準エラーを表示しません。既存のページ情報や Chrome / MCP が保存するファイル全体を匿名化する機能ではありません。

各操作は `[1/N] succeeded ...` / `failed ...` と所要時間を順次出力します。失敗後は後続操作を実行せず、完了済みの結果を保持します。

- `--full`: 取得したテキスト・要素を省略せず表示。
- `--filter TEXT --offset N --limit N`: 要素を大文字小文字を区別しない文字列で絞り込み、ページング。本文にはフィルタを適用しません。
- `--text-limit N`: 本文プレビューの文字数。
- `--output /tmp/new-report.json`: 各操作後に JSON レポートを更新。既存ファイルは拒否し、新規ファイルは所有者のみ読み書き可能にします。

診断情報はページ・snapshot・console ごとに `ok` / `unavailable` / `failed` を区別します。診断要求は各1.5秒で打ち切り、元のエラーを保持します。診断取得失敗を理由に送信・更新操作を繰り返さないでください。

## 詳細設定

`--timeout MS`、`--show-tools`、`--show-tool-schemas`、`--debug` が利用できます。CDP 起動には `--cdp-host`、`--cdp-port`、`--cdp-startup-timeout`、`--chrome-path`、`--chrome-log-file` を指定できます。引数なしの実行でオプション一覧を表示します。

`--server-command COMMAND` または `MCP_SERVER_COMMAND` でサーバーを差し替えられます。この場合はMCPサーバーの固定チェックを省略します。信頼できるコマンドのみ指定してください。

## 開発・保守

```sh
npm run check
npm test
npm run test:browser
```

`npm test` は Chrome・外部サイトへの接続不要です。`test:browser` はインストール済み Chrome を独立した一時プロファイルで起動し、同梱 HTML のみを操作します。`MCP_SERVER_COMMAND` は解除して実行してください。既存のログイン済みブラウザは操作しません。

検証範囲、バージョン更新、障害の切り分けは [保守手順](references/usage-notes.md)、Codex の操作方針は [SKILL.md](SKILL.md) を参照してください。
