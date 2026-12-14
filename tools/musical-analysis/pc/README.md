# PCで長尺音源を事前解析する

PCで音源を追加・差し替える際の待ち時間を短縮するための入口。端末上の解析と同じ入力変換、窓、モデル重み、音高判定、和音処理、保存形式を使う。主旋律の特徴量をネイティブRust、推論をTensorFlow CPUで実行し、独立した和音解析を並行して進める。GPUは使わない。方式の比較と採否は [#589](https://github.com/lambig/ABService/issues/589) を参照する。

## 準備と実行

リポジトリのNode環境と `npm ci`、Rust 1.99.0、Python 3.12の仮想環境を用意する。仮想環境に `requirements.txt` をインストールする。新しいPC依存はこの実行経路だけで使い、ブラウザーには不要。Rust依存とモデルはリポジトリの固定済み入力を使う。実解析中のネットワーク取得はない。

リポジトリルートで `CARGO_HOME` を設定し、必要なら `RUSTC`、`CARGO` を固定ツールチェーンへ向けて実行する。

```sh
python -m pip install -r tools/musical-analysis/pc/requirements.txt
node tools/musical-analysis/pc/build.mjs
node tools/musical-analysis/pc/analyze.mjs --audio input.flac --output analysis.json --python python
node tools/musical-analysis/pc/analyze.mjs --status --output analysis.json
```

`--python` には準備した仮想環境の実行ファイルを指定できる。コマンドの引数と上限は `--help` で確認する。`--threads` はCNNのCPUスレッド数。特徴量は6系列を並列処理し、和音も並行するため、全体のCPU使用数の上限を表す値ではない。

ビルド済みWASMとソースの照合に失敗したら、[端末解析の再構築手順](../../device-analysis/README.md)に従う。PC用ライブラリと結果検査コードはローカルに生成する。ソース・生成物・Node依存を変えた後はPC側も再構築する。

## 結果と中断

両解析の成功、入力と実行版の再照合、保存形式の検査、一時ファイルの読み戻しを通過してから出力を置き換える。そこまでの失敗・取消は前の結果を保持する。強制的なOS終了や置換後の媒体障害まで保証するものではない。

進捗・失敗理由・実測値は出力の隣の `.status.json` に残る。音源識別や端末情報を含むため、実音源の出力とともに非公開側へ置く。`--status` は保存状態とプロセスの可視性を分けて表示する。進捗が古い、またはプロセスが見えないことだけで成功と判断しない。

Ctrl+Cと実行上限で子プロセスを停止し、自分の一時ファイルを清掃する。同じ出力への同時実行は `.lock` で拒否する。OS強制終了後に残るロックは、記録した処理が終了していることを確認してから取り除く。

生成JSONは[既存の管理取込](../README.md#pwaでの保存と同期)で利用する。互換性のある保存済み解析の再生成は不要。浮動小数点演算の実装が異なるためビット一致は保証せず、ほぼ同値の隣接候補では選ばれる音高が変わり得る。窓・閾値を変えて速度を稼ぐ方式ではない。

音源長の1/4以内を評価目標とするが、PC・競合負荷・入力によって変わる。比較試作の時間だけで通常コマンドの性能を保証しない。受け入れは入力読込みから保存・読み戻しまでを測り、出力の互換性と品質差を併せて判断する。

## 検証

```sh
node --test tools/musical-analysis/pc/pc.test.mjs
node tools/musical-analysis/pc/compare.mjs python
node tools/musical-analysis/pc/compare-model.mjs python
```

最初の試験は実子プロセスによる中断・異常終了・応答破損と、ファイルの保存保護を確認する。残る二つは固定Python環境を使い、通常コマンドの合成FLAC結果と、伴奏付き合成PCMの全推論値をWASMと照合する。実音源の品質・長尺性能は代用しない。
