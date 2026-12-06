# Album詳細Queryの方式比較（#393）

2026-12-04。結論は**現行のHibernate Reactive / Panacheを維持する**。QueryだけをVert.x SQLへ移す技術的な選択肢は確認できたが、製品負荷での移行必要性と読取一貫性の要件は確定していない。CommandのRepository・集約・トランザクション境界は変更しない。本記録は比較調査の判断であり、Query移行や製品全体の性能受け入れを意味しない。

## 調査開始条件

[#393](https://github.com/lambig/ABService/issues/393)の「Quarkus本体の次回大きな更新時」を、起票後の系列更新が満たしたと判断した。[a07d01b2](https://github.com/lambig/ABService/commit/a07d01b2ca297e17b32692b566ede07dc3d54f36)はQuarkus 3.38.3から3.40.1.2へ移り、関連拡張も同時に更新した。単一パッチの追従とは異なる、比較の前提を再確認する機会である。

[#279](https://github.com/lambig/ABService/issues/279)は本Issueへの統合を理由に閉じられており、Blaze採用を表していない。[#280](https://github.com/lambig/ABService/issues/280)の同一セッション内の逐次実行は維持する。静的フロントの計測Issue #246を、動的Queryの並列化要求とは扱わない。保守負担や本番レイテンシの悪化も、今回の開始根拠にはしていない。

## 固定した検証対象

- ベース: `f25e55995af17c48f7adcac124d963bc323623b0`。
- Quarkus 3.40.1.2、Hibernate Reactive 3.4.4.Final、Hibernate ORM 7.4.9.Final、Java 25、Gradle 9.9.2、PostgreSQL 15.20。依存を変更せず、リポジトリのworkspaceコンテナで実行した。
- 既存の`GetAlbumService`と、テスト内のVert.x PreparedQuery版を比較。後者の逐次版と並列版は同じ4クエリ・同じ列マッピングを使用する。並列版はAlbum取得後に外部音源と「Track→TrackTune」を並行購読する。
- 同じ`AlbumViewMapper`を用い、URL組立、価格、イベント、トラック名、チューンの順序を含む最終DTOを比較する。SQLを数えるだけの簡易代用品ではない。ただしMapper自体の正しさは既存テストの責務である。
- DBのデータはすべて合成値。0・1・24トラック、各トラック2チューン、2外部音源、未存在、下書き、公開向け/管理向け、nullの任意列を検証した。

## 候補の比較

| 候補 | 型・投影・保守 | 接続とトランザクション | 今回の判断 |
| --- | --- | --- | --- |
| Quarkus Data Hibernate Reactive Stateless | `RecordRepository.Reactive`、`@Find`/`@HQL`/`@SQL`とprocessorで記述を減らせる。3.40ガイドでもexperimentalで、API・パッケージ名の安定保証はない。[ガイド](https://quarkus.io/version/3.40/guides/quarkus-data-hibernate/) | Statelessは永続化コンテキストを持たないが、独立した接続を自動的に提供する意味ではない。固定版HRのネストした`withStatelessSession`は同じセッションとDBバックエンドを再利用した。Quarkus Data拡張そのものの導入・生成コード・並列挙動は未検証。 | 最優先候補としてAPIと制約を確認したが、今回は採用しない。安定化と固定版での生成コード・境界検証が再評価条件。 |
| Vert.x Reactive SQL Client | 既存依存でPreparedQueryを実行できる。列とDTOの対応は手動。本試作はAlbum列の変換と3種類の子行変換が追加になる。SqlTemplateもPreparedQueryの薄いラッパーで、名前付き引数・RowMapperを支援するが、DBスキーマとJava型の整合を自動的に保証するものではない。[SQL Templates](https://vertx.io/docs/4.5.36/vertx-sql-client-templates/java/) | `Pool`からの各操作は接続を借りる。独立した読取は並列化できるが、1要求が複数接続を競合する。同一snapshotが必要なら接続と分離レベルを明示する。[3.40ガイド](https://quarkus.io/version/3.40/guides/reactive-sql-clients/) | 試作で実行可能性を確認。実需要が確認されたQueryの移行候補。全面移行は提案しない。 |
| Blaze-Persistence | Entity ViewはDTO投影の記述に適する。公式Quarkusガイドの経路は`EntityManager`とHibernate ORMである。[ガイド](https://quarkus.io/guides/blaze-persistence/) | 確認した一次資料から、現在のHibernate Reactiveと互換な非ブロッキング実行経路を裏付けられなかった。「対応しないことが証明された」とは扱わない。ORM対応版の存在だけではReactive対応の証拠にならない。 | 非ブロッキングという採用条件を満たす証拠が不足するため除外。対応表・公式実例が得られた場合に再検討する。 |
| jOOQ | スキーマからのコード生成でテーブル・列の型安全性が得られる。生成環境、Flyway後のスキーマとの同期、差分レビューを追加で維持する必要がある。[code generation](https://www.jooq.org/doc/latest/manual/code-generation/) | `Publisher`だけでは非ブロッキングにならず、R2DBC Connection/ConnectionFactoryが必要。[reactive fetching](https://www.jooq.org/doc/latest/manual/sql-execution/fetching/reactive-fetching/) Quarkiverseの基本例はJDBCであり、今回のReactive経路をそのまま置換できる証拠ではない。[拡張](https://github.com/quarkiverse/quarkus-jooq) | 型安全SQLの必要性が接続基盤・生成管理の追加負担を上回る場合の候補。固定版Quarkus・R2DBC・拡張の組合せは未検証で、採用しない。 |
| JPA Criteria on Hibernate Reactive | 既存エンティティの型とconstructor投影を再利用できる。動的条件は合成可能だが、今回の固定QueryではHQLより記述が増え、列名文字列だけでは完全な型安全性にならない。型安全な属性参照にはメタモデル生成が必要。 | `SessionFactory.getCriteriaBuilder()`と`Session.createQuery()`で実行できるが、同一Sessionの並列利用制約は残る。[HR 3.4 reference](https://docs.hibernate.org/reactive/3.4/reference/html_single/) | Queryの動的合成に具体的な保守課題が出た際の局所候補。並列化の解決策としては選ばない。 |

上流資料の時点は閲覧日であり、HR 3.4のWeb資料は3.4.10.Final、Vert.xのリンクは4.5.36を説明する。これを固定した3.4.4.Finalや現在の依存版の実行証拠とは扱わない。Quarkusは3.40ガイドを参照した。表の未検証項目のために依存を更新したり、製品コードへ候補を導入したりしていない。

本PoCの詳細Queryには動的sort/pagingがないため、その組立性は実測していない。Criteria・Blaze・jOOQは条件合成のAPIを持つ一方、SQL直書きでは句・引数の同期を自分で維持する。生成Queryで変動条件を表す方法も、移行対象が決まった時点で確認する。Native buildは未検証。試作では既存CDIと設定・テスト基盤を再利用できたが、採用時のAPIはRead Modelを返し、SQL/Row/Sessionをapplication層に露出させない形にする。

## 再現できた接続境界

1. StatefulとStatelessの双方で、同じストリーム中の`withSession` / `withStatelessSession`のネストは同一インスタンスだった。逐次`pg_backend_pid()`も一致した。メソッドを分けるだけでは独立セッションにならない。
2. HRの同一Sessionに複数のreactive streamを並行実行させることは公式契約に反する。既存の逐次実行を維持し、既知の禁止パターンを製品コードへ入れていない。Statelessなら安全とする保証も確認していない。[HR reference](https://docs.hibernate.org/reactive/3.4/reference/html_single/)
3. Vert.xの接続上限2に対して6要求を同時購読し、各要求で接続を保持した`pg_sleep(0.05)`を実行した。DBバックエンドは2個、全要求は157.845 msで完了した。接続を無制限に増やすのではなく、空きがない間に待機することを確認した。無制限負荷や待機キュー上限・タイムアウト・キャンセル時の挙動を測った試験ではない。
4. 1接続のREPEATABLE READトランザクションでtitleを読み、別接続でtitleを更新した後、元の接続は旧値、別の読取は新値を観測した。Pool上の独立Queryをcombineしても同じsnapshotにはならない。今回の製品Queryは複数SELECTを1つのREPEATABLE READ snapshotに固定する契約ではないが、移行時には更新との交錯を受け入れられるかを決める必要がある。
5. 同じ接続上のpipeliningは複数接続による並列処理と区別する。Quarkusの例は`withConnection`で同一接続を明示している。今回の並列PoCはPoolを直接使った別の経路である。[pipelining](https://quarkus.io/version/3.40/guides/reactive-sql-clients/#pipelining)

### Album詳細1要求の接続割当

接続観測の基点は `2716f96d615e76b7a162b7c4208a7461c95f11a5`。2026-12-06、同じ固定依存と専用の合成データDBで、既存PoCの各データSELECT自身に `pg_backend_pid()` とDB側時刻を付けた。`Pool.preparedQuery` の取得・返却とAlbum→関連照会の順序は保持し、別のPID照会や `withConnection` による読取経路への置換はしていない。空結果も観測行を1行返し、その行はDTOから除く。逐次・並列とも既存Hibernateの最終DTOとの一致を確認する。

| 1要求の条件 | データ照会数 | 異なるDB接続ID | DB観測区間の最大重なり |
| --- | --- | --- | --- |
| 24トラック・逐次、追加保持なし | 4 | 1 | 1 |
| 24トラック・並列、追加保持なし | 4 | 2 | 1 |
| 24トラック・逐次、各照会50ms保持 | 4 | 1 | 1 |
| 24トラック・並列、各照会50ms保持 | 4 | 2 | 2 |
| 24トラック・並列、各照会50ms保持・空き1接続 | 4 | 1 | 1 |

照会4回の接続割当と、使われた物理接続の種類数を区別する。逐次では4照会が同じ接続を再利用した。並列ではExternalAudioとTrack→TrackTuneが2接続へ割り当てられたが、短いSELECTではDBの実行区間が重なるとは限らない。50ms保持は同時実行を観測可能にする専用条件であり、元の速度比較や製品負荷の測定ではない。空き1接続の条件は、別の接続を予約したまま同じPool読取を実行する。並行購読した照会は1接続で順次DB処理を完了し、DTOも一致した。クライアント内部の待機とpipeliningを分離する計測ではなく、タイムアウト・待機キュー上限・キャンセルの保証は含まない。

外部音源・Trackがともに空の場合は3照会、Album未存在は1照会を記録し、観測用の空行が結果へ混入しないことも確認する。DB観測区間は各statementの開始から最後の観測列評価までであり、応答転送・接続返却までの占有時間や純粋なプール待ち時間ではない。SQLへの計測列・外部結合・整列による摂動もあるため、無計測時の接続割当が常にこの値になるとは保証しない。これらは現状維持の採否を変更する根拠ではなく、試作の接続消費と並列性の限界を具体化する証拠である。

## ローカル測定結果

単一クライアント、Album 1件・Track 24件・TrackTune 48件・外部音源2件。各列は合成データで、30回のwarmup後に100回測定した。DB/アプリは同じ開発ホスト、接続上限2。2巡目は順序を反転した。HTTP・認証・JSONシリアライズ・ネットワーク遅延・代表データ量を含まず、同じホストで別タスクも実行しているため、製品のSLOや改善率へ外挿しない。

| 方法 | 1巡目 p50 / p95 (ms) | 逆順の2巡目 p50 / p95 (ms) | 100読取の照会数 |
| --- | --- | --- | --- |
| 既存Hibernate逐次 | 7.277 / 15.292 | 4.518 / 10.503 | HQL実行400 |
| Vert.x逐次 | 1.189 / 2.062 | 0.697 / 1.327 | PreparedQuery発行400 |
| Vert.x並列 | 1.055 / 1.614 | 0.953 / 2.579 | PreparedQuery発行400 |

照会数はHibernate statisticsのquery execution countとSQLヘルパーの発行数で確認した。DB側の独立したstatement traceではなく、接続初期化・トランザクション制御文も数えていない。両実装とも該当なし1、トラックなし3、トラックあり4のデータ照会であることを、DTO一致の試験とともにassertした。

この条件ではVert.xへの直接アクセスは短かったが、**並列版が逐次版より優れる結果は安定していない**。SQL本数は減っていない。ORMを外す効果と並列化の効果を同一視しない。現在の局所測定だけを移行理由にすると、手動マッピングと接続競合を増やす判断を正当化できない。

マッピングの記述量は、整形済みPoCの`audios`開始から`parallelRelations`終了まで137行（コメント・空行を含む）を追加する構成である。Albumの変換では22列を対応付ける。既存Mapperを共有した分は新規実装量に含めない。この行数は方式間の生産性指標ではなく、手動で同期すべき範囲の目安である。

## 実行方法と判断の再開条件

`backend/src/integrationTest/java/com/abservice/application/query/album/AlbumQuery393IT.java`は明示的な環境変数を指定した場合だけ実行する調査用ハーネスである。通常CIの合否へ性能閾値を追加しない。既存workspace環境で、appsサービスを停止してからtoolsサービス内で次を実行する。接続先はそのworkspaceの合成データ用DBを使用する。

```sh
env ABSERVICE_QUERY393=true bash backend/gradlew -p backend integrationTest \
  --tests com.abservice.application.query.album.AlbumQuery393IT --rerun-tasks
```

2026-12-04の比較4試験は失敗0・skip0。DB初期化規約を含む当時の統合テスト全499件も、opt-inを有効にして失敗0・skip0を確認した。接続観測の追加時は `albumRequestConnectionAssignments` と既存の `equivalentDetailsAndVisibility` の2試験を実行し、失敗0・skip0。速度比較は再実行していない。標準JUnit XMLの`QUERY393`行に測定結果を残す。接続観測は `QUERY393_CONNECTION` と `QUERY393_CONNECTION_SUMMARY` が照会別ID・時刻・行数と要求別集計を保持する。初回の起動を含む数値は測定に入れない。各試験前に既存規約の`CleanDatabase`で、そのworkspaceのテストDBを初期化する。各シナリオ末尾でも自分で作ったIDの行を削除する。初期化は計測区間に含めない。実データを持つDBへ接続して実行しない。新方式はすべてテストソース内であり、アプリの実行経路を置き換えていない。

再検討は次のいずれかが具体化した時点で行う。

- 動的Queryに対する性能要件が示され、代表データ・要求並列数・DB遅延で現行方式が目標を満たさない。まず同じsnapshot要件・SQL本数でVert.x逐次を比較し、並列化は接続予算・待機・キャンセルまで含めて別に判定する。
- Query条件の合成やDTO変更で具体的な保守課題が発生する。その課題を含む例でCriteria、生成Query、SQL DSLを比較する。
- Quarkus Dataが安定化する、必要APIが進展する、BlazeのHibernate Reactive対応を裏付ける一次情報が得られる、または次のQuarkus系列更新で前提が変わる。

その際は待機キューの上限・タイムアウト、並行更新時の複合DTO、例外・キャンセル後の接続返却を追加検証する。移行するとしても対象Queryを限定し、Commandの境界を巻き込まない。これらの移行条件が未成立でも、独立した機能開発やフロントの計測を止めない。
