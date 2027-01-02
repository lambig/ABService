package com.abservice.application.query.album.model;
import java.util.Map;
import java.util.Optional;

import java.time.Instant;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * アルバム詳細の Read Model DTO
 *
 * <p>
 * Query 側（CQRS Read）が {@code infrastructure.persistence.datasource}
 * 経由で取得したアルバムを、
 * 読み取り専用の表現として保持します。ドメインオブジェクトではなく、照会結果をそのまま外部（presentation）へ渡すための平坦な DTO です。
 * </p>
 *
 * <p>
 * トラック（とそのチューン構成）・外部音源はアルバム本体とは別クエリで 取得した結果を受け取って含めます（複数の {@code @OneToMany}
 * コレクションを1クエリで JOIN FETCH すると Hibernate の multiple-bag-fetch 制約に抵触し、ページング付き一覧では
 * JOIN FETCH 併用でページングが崩れる ため）。初出イベント情報（{@code eventName} 以下）は
 * {@code AlbumTableRecord} 自身の直接カラムのため、 JOINなしで含められます。
 * </p>
 *
 * <p>
 * トラックを埋めるのは詳細照会だけです。一覧照会では空になります（一覧は曲目を出さないため引きません）。
 * </p>
 *
 * @param albumId
 *            アルバムID（ドメインID・UUIDv7形式の文字列）
 * @param revision
 *            編集の世代。作品本体の行の版で、更新要求の {@code expectedRevision}
 *            と突き合わせる（#287）。トラック等の 子は別の編集単位のため、子だけの変更ではこの値は進まない
 * @param title
 *            アルバムタイトル
 * @param releaseDate
 *            リリース日（ISO-8601形式の文字列）
 * @param artistDisplayName
 *            アーティスト表示名
 * @param artistSortKey
 *            アーティストソートキー（nullable）
 * @param description
 *            作品の概要説明（nullable。null は説明なし）
 * @param descriptionFormat
 *            概要説明のマークアップ形式（列挙子名）
 * @param catalogNumber
 *            カタログナンバー（nullable）
 * @param isdn
 *            ISDN（nullable）
 * @param eventName
 *            初出イベント名（nullable）
 * @param eventDate
 *            初出イベント開催日（ISO-8601形式の文字列。nullable）
 * @param eventPlace
 *            初出イベント会場（nullable）
 * @param eventSpaceNumber
 *            初出イベントスペース番号（nullable）
 * @param eventCircleName
 *            初出イベントの頒布サークル名（nullable。名義と違うことがある）
 * @param eventNote
 *            初出イベント補足情報（nullable）
 * @param publishedAt
 *            公開日時（nullable。null は下書き。UTC の {@link Instant}）
 * @param coverImageKey
 *            カバー画像の保管キー（nullable。編集の更新要求が受け取るのはこの値で、配信URLではない）
 * @param coverImageUrl
 *            カバー画像の配信URL（nullable。保管キーと配信設定から組み立てた値で、DBに保存されるのはキーのみ）
 * @param basePrice
 *            頒布の基準額（nullable。null は額が決まっていない）
 * @param originalWorkNote
 *            原作の出典の記述（nullable。null は記述なし。人が書いた一文で、トラックとの対応は述べない）
 * @param storeLinks
 *            公開する頒布先（表示順）
 * @param externalAudios
 *            外部音源（外部サービスの埋め込み元URL）の一覧。表示順の昇順
 * @param tracks
 *            トラックの一覧。トラック番号の昇順（詳細照会のみ。一覧照会では空）
 */
public record AlbumView(
        String albumId,
        int revision,
        String title,
        String releaseDate,
        String artistDisplayName,
        @Nullable String artistSortKey,
        @Nullable String description,
        String descriptionFormat,
        @Nullable String catalogNumber,
        @Nullable String isdn,
        @Nullable String eventName,
        @Nullable String eventDate,
        @Nullable String eventPlace,
        @Nullable String eventSpaceNumber,
        @Nullable String eventCircleName,
        @Nullable String eventNote,
        @Nullable Instant publishedAt,
        @Nullable String coverImageKey,
        @Nullable String coverImageUrl,
        @Nullable BasePriceView basePrice,
        @Nullable String originalWorkNote,
        List<StoreLinkView> storeLinks,
        List<ExternalAudioView> externalAudios,
        List<TrackView> tracks) {

    /**
     * 頒布の基準額の Read Model
     *
     * @param amount
     *            金額（通貨の最小単位）
     * @param currency
     *            通貨コード（ISO 4217）
     */
    public record BasePriceView(
            int amount,
            String currency) {
    }

    /**
     * 外部音源1件の Read Model
     *
     * @param externalAudioId
     *            外部音源ID（ドメインID・UUIDv7形式の文字列）
     * @param displayOrder
     *            アルバム内での表示順（1, 2, 3, ...）
     * @param url
     *            埋め込み元URL
     */
    public record ExternalAudioView(String externalAudioId, int displayOrder, String url) {
    }

    /**
     * トラック1件の Read Model
     *
     * <p>
     * <b>入力されたタイトルと、出す名を別々に持ちます。</b> タイトルは省略でき、省いたトラックの名はチューン名を繋いだものに
     * なります（#360）。1つの項目に畳むと、名を出したい側が省略を知れないだけでなく、<b>読んだ名をそのまま書き戻す経路</b>が
     * できてしまいます——省略していたトラックが、無関係な保存のたびに明示タイトルへ変わり、以後チューン名に追従しなくなります。
     * </p>
     *
     * @param trackId
     *            トラックID（ドメインID・UUIDv7形式の文字列）
     * @param trackNo
     *            アルバム内のトラック番号
     * @param title
     *            入力されたトラックタイトル（nullable。null は省略で、名はチューン名から決まる）
     * @param name
     *            出すときの名。タイトルを省いたトラックではチューン名を繋いだもの
     * @param artistDisplayName
     *            トラック個別のアーティスト表示名（nullable。null はアルバムの名義を継承）
     * @param artistSortKey
     *            トラック個別のアーティストソートキー（nullable）
     * @param sectionKey
     *            作品内の見出しの識別子（nullable）
     * @param sectionTitle
     *            共有する見出し（nullable）
     * @param tunes
     *            チューン構成の一覧。登場順の昇順
     */
    public record TrackView(
            String trackId,
            int trackNo,
            @Nullable String title,
            String name,
            @Nullable String artistDisplayName,
            @Nullable String artistSortKey,
            @Nullable Integer sectionKey,
            @Nullable String sectionTitle,
            List<TrackTuneView> tunes) {
    }

    /**
     * トラック内のチューン構成1件の Read Model
     *
     * <p>
     * 入力された欄と現在の曲マスタを分けて保持する。
     * </p>
     *
     * @param seq
     *            トラック内での登場順（1, 2, 3, ...）
     * @param tuneTitle
     *            チューン名（nullable）
     * @param composerCreditOverride
     *            作曲者クレジット（nullable）
     * @param arrangerCreditOverride
     *            アレンジャークレジット（nullable）
     * @param sourcePerformerCredit
     *            この構成曲の元になった演奏者（nullable）
     * @param linkUrl
     *            リンクURL（nullable）
     */
    public record TrackTuneView(
            int seq,
            @Nullable String tuneTitle,
            @Nullable String composerCreditOverride,
            @Nullable String arrangerCreditOverride,
            @Nullable String sourcePerformerCredit,
            @Nullable String linkUrl, @Nullable String tuneId, @Nullable String synonymId, @Nullable String masterTitle,
            @Nullable String defaultComposerCredit, @Nullable String defaultArrangerCredit,
            @Nullable Map<String, String> synonyms, @Nullable String publishedTuneId) {
        public @Nullable String displayTitle() {
            return Optional.ofNullable(synonymId)
                    .map(this::alias)
                    .orElseGet(this::canonical);
        }

        private @Nullable String alias(String id) {
            return Optional.ofNullable(synonyms)
                    .map(names -> names.get(id))
                    .orElse(null);
        }

        private @Nullable String canonical() {
            return Optional.ofNullable(masterTitle)
                    .orElse(tuneTitle);
        }

        public @Nullable String composer() {
            return Optional.ofNullable(composerCreditOverride)
                    .orElse(defaultComposerCredit);
        }

        public @Nullable String arranger() {
            return Optional.ofNullable(arrangerCreditOverride)
                    .orElse(defaultArrangerCredit);
        }
    }
    /**
     * 公開する頒布先。
     *
     * @param label
     *            表示名
     * @param url
     *            頒布ページ
     */
    public record StoreLinkView(String label, String url) {
    }
}
