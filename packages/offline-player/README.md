# Offline listening application

配布元から試聴packageを準備し、保存済みのManifest・shell・音源を一つの試聴操作へ接続する。保存方式をプレイヤーへ漏らさない。準備は `packages/listening-preparation` の `prepare`、起動時の昇格・不要世代の削除は同じく `startup` を使い、取得は `packages/distribution-client` を通す。

## 準備と起動

- 起動時に `startup` で、このページが再生に使うactive packageを決める。他のタブが開いていなければ、準備済みのpendingを検証して昇格し、どこからも参照されない世代を削除する。曲目・選択中の表示・作品情報は、active packageから組んだ表示データ（`packages/listening-presentation`）だけから出す。Manifestを読むのはプレイヤーと保存領域だけで、画面はManifestへ戻らない。
- 準備の画面（token入力と保存の操作）は、準備済みでないときと、「配布物を準備する」で明示的に開いたときだけ表示する。通常の試聴では出さない。再認証を求められたときは準備の画面に留まり、準備済みのpackageでの試聴は続けられる。
- 選んだ作品の作品名・名義・artwork・説明を、`packages/listening-presentation` の表示データから表示する。artworkは検証済みの実体を描き、説明の画像とリンクは取りに行かない。欠けた項目の区画は出さない。見た目は仮で、画面全体の構成は #479 が受け持つ。
- プレイヤーの状態の変化から試聴画面の状態（#479 A の語彙）を `followPlayback` で進め、描画の寿命と描画値の戻しをこの状態で決める。playing と、再生中から入ったシーク（seeking）の間だけ描き、paused では GPU を放して直前の構図を静止画で残し、それ以外では破棄する。今の状態は canvas の `data-presentation-state` に出る。
- 表示の文言とボタンの可否は `settledPhase`（シーク中は戻り先の状態）で決め、一瞬のシークで表示をちらつかせない。
- 「アプリと音源を保存」は、入力欄の端末tokenで配布元からpackageを取得し、不足・破損した実体だけを取り直して、pendingとして準備する。新しい版はすべてのタブを閉じて開き直した後に切り替わる。activeと同じ版なら切り替えずにその場で修復する。
- tokenは入力欄と準備の呼び出しの間だけ持ち、保存もログ出力もしない。読み込み直すと入力し直しになる。
- 再生resolverはOPFSの実体検証済みBlobだけを返す。通信が戻っていても再生操作から自動ダウンロードしない。途中で失敗しても準備完了としない。
- readinessは実OPFS inventoryと、同じshell世代の全ファイル検証結果から判定する。判定はその時点の観測であり、以後の消去や破損を保証しない。選曲時にも音源を再検証し、失敗時は準備完了表示を取り下げる。
- 失敗の表示と `console.warn` の診断には、段階・assetId・mediaType・分類だけを出し、tokenと署名URLは出さない。

`/offline-player/` 専用scopeで先行shellのworkerを再利用する。音源はshellのallowlistに含めない。既存公開・管理画面とは独立した展示用の試聴UIで、合成音fixture・基本スタイルは先行playerを参照する。操作UIと背景演出の完成度は分けて扱う。画面全体の表現と体験の到達基準は [#479](https://github.com/lambig/ABService/issues/479)、統合の受け入れは [#476](https://github.com/lambig/ABService/issues/476) が正。

## 展示操作と管理ロック

ジャケットから作品を選び、「展示を開始」で選択中のアルバムを繰り返す。再生中の作品選択はその作品の先頭から再生を続け、波形は進捗表示と再生位置の選択を兼ねる。試聴者が停止する操作は不要。音量は端末側のメディア音量で調整する。ヘッダーの作品名は曲名より大きく一行で表示し、長い名前は省略表示する。選択欄では、収まらない作品名を左右へゆっくりスクロールする（動きを抑える設定では省略表示）。背景演出は候補段階。

縦画面の作品選択はシークバー下の横一列、横画面では左側の2列（幅1000px以上では3列）で、右側に大きなジャケットを表示する。送り矢印はスクロール方向に合わせる。管理メニューの「スペース表示」は端末内へ保存し、ヘッダーに表示する。

波形概要の新規生成は64MiB以下・10分以下・2ch以下、元レートのfloat32 PCM換算256MiB以下の検証済みFLACに限定する。容量を先に判定し、先頭42バイトのSTREAMINFOから長さとPCM量を確認してから全読込/decodeを行う。長さ不明・未対応形式・上限超過は波形を省き、進捗表示・通常シーク・再生を維持する。再利用できる256点の概要キャッシュは全デコードを必要としない。上限は概要生成の作業量を制限するもので、ブラウザー内部の一時メモリ総量の保証値ではない。配布と再生の入力上限は変更しない。

初回の展示開始時に、管理者が端末上で6桁以上の管理PINを設定する。「管理」を2秒長押しし、PINを照合すると全画面・展示設定を操作できる。管理欄でのタップ・クリック、キー操作、入力、スクロールから5分間操作がなければロックする。解析中に期限が来た場合は処理を中断しないよう終了まで待つ。展示に戻すときは「管理を閉じる」で直ちにロックできる。通常の作品選択とシークには認証を求めない。PINの平文は保存せず、端末内にランダムsalt付きPBKDF2検証値と試行制限を保存する。5回の照合失敗後は30秒間受け付けない。保存失敗・破損時は管理操作を解錠しない。

これは試聴画面の操作保護であり、配布認証やOSのキオスク制御とは別。ブラウザーのデータ消去・開発者ツール等を操作できる端末管理者に対する保護境界ではない。管理PINはブラウザーのプロファイルとオリジンに属する。忘れた場合の画面内リセットは用意しておらず、端末管理者によるアプリデータの初期化・音源の再準備が必要になる。

全画面APIだけではOSのホーム・アプリ一覧やブラウザー自身の戻る操作を封鎖できない。[Androidの画面固定](https://support.google.com/android/answer/9455138?hl=ja)と解除時の端末認証は端末側で設定・確認する。Chromeを固定する場合はChrome全体が対象となるため、ブラウザー内の移動制限まで成立したとは扱わない。専用端末での強い制限には、別途[管理端末のlock task mode](https://developer.android.com/work/dpc/dedicated-devices/lock-task-mode)等の設計が必要。

## 検証用の配布元

`distribution.ts` は、`vite preview` にだけ足す検証用の配布元。backendの試聴配布APIと同じ経路（package、音源の取得URLの解決、`/assets/{assetId}` の公開画像）と応答の形を、同梱の合成FLACと1画素のPNGで返す。本番の配布元ではなく、tokenと署名URLは形だけを真似る。

- token は `distribution.ts` の `fixtureToken`。
- 配布する版は2つ。v1は作品クロスフェードと曲音源の併用（音源2つとartworkを必須）。v2は作品クロスフェードのみで、v1と音源1つ・artworkを共有する。`POST /__distribution?version=v2` で切り替える。
- 通信の失敗・期限切れ・中断は、試験側がPlaywrightのrouteで差し込む。

## 実行

`npm ci` → `npm run build:offline-player` → `npm run preview -w abservice-offline-player`。
http://127.0.0.1:4179/offline-player/ を開き、`fixtureToken` を入力して保存する。準備後にすべてのタブを閉じ、同じURLを通信なしで開き直す。

実機での調整と観測は、URL の hash で行う（例: `/offline-player/#probe&scale=0.5&fps=30`）。`probe` で CPU（1 回の描画までの main thread 全体と、そのうちの renderer）と GPU を分けた観測、起動時の計測点を画面に重ね、`dpr`・`scale`・`effects`・`fps` で描画の予算を変える（範囲は `packages/visualizer` の README）。hash だけを変えたときは読み込み直す。

`probe` では音声側も重ねる（#290 の計測契約）。

代表描画負荷は `/offline-player/#probe&load=scene` で有効にして読み込み直す。同じPWAとrendererでcanvasを画面全体へ広げ、検証済み表示データのartwork・作品名・名義をatlasへ渡す。背景にはartworkをもう一度sampleする面を足し、縦画面では上下、横画面では左右にartworkと文字を配置する。通常のstudy表示とはprobe内の `scene` 行で区別できる。作品切替ではatlasを作り直し、artwork欠落時は中立の生成面、文字欠落時は空表示に戻す。

比較では同じ音源・再生位置・向き・viewportを固定し、`scale` と `fps` を一つずつ変える。`effects` は明るさの倍率で、演算量を減らすノブではない。cycle CPU、renderer CPU、GPU submitから完了通知まで、音声側の観測を別々に記録する。DOMの操作・作品情報は描画解像度を下げてもCSSの解像度を保つが、atlas内の文字とartworkは同じ低解像度になる。層別解像度、最終的な表現、実機での可読性・性能合格はこのモードの導入だけでは確定しない。

`scene-load.spec.ts` はこのモードの素材接続、縦横の実canvas寸法、pause時の静止画、artworkのない別作品への切替を検査する。管理欄は通常画面と同じ長押し・PIN経路で操作できる。headlessの機能検査であり、実機性能の証跡には使わない。

- sampleRate と render quantum の長さ、特徴量の通知の件数と間隔（AudioContext の時刻）
- Worklet の平均負荷率（通知の区間ごとの値の分布）
- `playbackStats` の音切れと遅延。停止・選び直しで接続を捨てる直前の値を残す
- 「DSP ベンチマーク」ボタン: 選んでいる音源（未選択なら最初の音源）を main thread で decode し、チャンネルの配列をコピーせずに worker へ移して、先頭 30 秒について同じ DSP の quantum ごとの処理時間を測る。decode の間は main thread が塞がるため、押したときだけ走る。再生前は sampleRate を 48000 と仮定する
- ベンチマークと実再生は別の証拠として測り、重ねない。重ねると worker と decode の負荷で Worklet の平均負荷率と音切れが悪くなるため。再生中・読み込み中はボタンを押せず、ベンチマークの間は再生を始められない。実際の sampleRate で測るには、一度再生して一時停止してから押す

`npm exec -w abservice-offline-player -- playwright install --with-deps --only-shell chromium` の後、`npm run test:offline-player:browser`。

ブラウザ試験は同じbrowser contextでの全ページ終了と新ページ起動を扱う。

- 準備から通信なしの起動・選曲・再生までと、再生時に通信しないこと
- 別タブが旧版を使っている間は昇格せず、全タブを閉じた後に昇格し、旧版だけが使っていた実体を削除すること（実Web Locks）
- 未完了の新版へ切り替えず旧版で起動し、再準備で続きから取り直すこと
- 起動時の実体の欠落・破損の検出と、欠けた実体だけの取り直し
- 取得中のtoken期限切れ・署名URLの期限切れ・取得途中の中断の後、検証済みの実体を取り直さないこと。診断にtokenと署名URLを出さないこと
- 容量不足・app非互換・形の正しくないtokenでは取得を始めないこと
- tokenをlocalStorage・sessionStorage・URLに残さないこと。準備済みの端末では準備の画面を出さず、再認証を求められたら準備の画面に留まること
- 通信なしで作品情報とartworkを表示し、説明の画像とリンクを取りに行かないこと
- shell・書体の欠落を準備完了としないこと

ブラウザプロセス/OS再起動、Android実機の可聴出力・音切れ・長時間メモリ・消去耐性、実backendと実S3からの取得（本番CORSを含む）の評価とは区別する。

Vite previewと同梱合成音は検証専用。ブラウザ試験は永続化許可や失われたshellの修復、完成した表現・体験の受け入れを保証しない。実Androidの受け入れは [#478](https://github.com/lambig/ABService/issues/478)、本番からの取得・端末準備の受け入れは [#480](https://github.com/lambig/ABService/issues/480) で管理する。

## shellのビルド

Viteが `dist/assets` に出したファイルは、入れ子のディレクトリも含めてshellへ収録する。HTML・CSS・JavaScriptだけを世代付き参照へ書き換え、フォントや画像は元のバイト列を保持する。文字列へ変換してからハッシュを取ると、異なるバイナリが同じ文字列へ崩れて同じ世代になるため、世代は元バイト列のハッシュから決め、shellの検査値は実際の配布バイト列から作る。

ビルド検査は一時ディレクトリで実際の `build.ts` を実行する。バイナリ保持・入れ子のCSS参照・配布ハッシュ・作成順によらない世代・バイナリ変更による世代更新を確認する。検査用のWOFF2名のバイト列は破損を検出するための合成データで、書体そのものではない。

## 書体

日本語の書体は公開サイトと同じ Klee One を同梱する（宣言と選定の理由は `packages/player/src/style.css` と player の README）。実体は `dist/assets` に出るため shell の収録対象になり、欠落・破損は shell 未完了として準備完了を取り下げる。Manifest の表示素材（presentation asset）ではない——書体はアプリの一部で、配布 package ごとに変わらない。

ブラウザ検査は、保存後の通信なし起動で面が届き、日本語とラテンの見本が同梱書体の字形で描かれることと、書体だけを欠いた shell を準備完了とせず、通信なしの起動では OS の書体へ落ちることを確認する。
