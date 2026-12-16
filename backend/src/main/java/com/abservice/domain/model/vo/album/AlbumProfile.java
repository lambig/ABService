package com.abservice.domain.model.vo.album;
import java.util.List;
import java.util.Objects;
import java.util.regex.Pattern;
import java.util.Set;
import org.jspecify.annotations.Nullable;
import com.abservice.lib.Result;
import com.abservice.lib.ErrorResult;

import java.util.Optional;
import java.util.function.Function;
import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
/**
 * 作品単位の分類。曲の種別や原作表記とは独立している。
 *
 * @param caption
 *            ひとこと。空文字は未登録
 * @param classifications
 *            先頭を並べ替えに使う順序付き分類
 */
public record AlbumProfile(String caption, List<Classification> classifications) implements ValueObject<AlbumProfile> {
    /** 空白とBOMだけの原作名が紙面の再取得を妨げないようにする。 */
    private static final Pattern VISIBLE = Pattern.compile("[^\\p{Z}\\x09-\\x0D\\x{FEFF}]");
    /** ひとことの上限 */
    private static final int CAPTION_LIMIT = 120;
    /** 原作・シリーズ名の上限 */
    private static final int NAME_LIMIT = 100;
    /** 原作を伴わない分類 */
    private static final Set<String> SIMPLE = Set.of("TRAD", "ORIGINAL");
    /** 誤った入力を無視して既存の分類を消すことはしない。 */
    private static final ErrorResult INVALID = new ErrorResult(
            "profile",
            "ひとこと、分類の重複、アレンジの原作名を確認してください",
            "ALBUM_PROFILE_INVALID");
    /**
     * @param kind
     *            分類
     * @param source
     *            アレンジのときだけ指定する原作
     */
    public record Classification(@Nullable String kind, @Nullable String source) {
        private boolean valid() {
            return "ARRANGEMENT".equals(kind)
                    ? Optional.ofNullable(source)
                            .filter(v -> v.equals(v.strip()))
                            .filter(v -> VISIBLE.matcher(v).find())
                            .filter(v -> printable(v, NAME_LIMIT)).isPresent()
                    : Optional.ofNullable(kind)
                            .filter(SIMPLE::contains).isPresent()
                                    ? source == null
                                    : false;
        }
    }
    private static boolean printable(String value, int limit) {
        return value.length() <= limit
                ? value.codePoints().noneMatch(Character::isISOControl)
                : false;
    }
    /** 値の順序を保持し、重複を拒否する。 */
    public AlbumProfile {
        caption = captionPolicy().verify(caption, Function.identity())
                .resolve(Policy::illegalArgument);
        classifications = entriesPolicy().verify(classifications, List::copyOf)
                .resolve(Policy::illegalArgument);
    }
    private static Policy<String> captionPolicy() {
        return Policy.of(
                value -> Optional.ofNullable(value)
                        .filter(v -> printable(v, CAPTION_LIMIT)).isPresent(),
                INVALID);
    }
    private static Policy<List<Classification>> entriesPolicy() {
        return Policy.of(
                entries -> Optional.ofNullable(entries)
                        .filter(list -> list.stream().allMatch(Objects::nonNull))
                        .filter(list -> list.stream().allMatch(Classification::valid))
                        .filter(list -> list.stream().distinct().count() == list.size()).isPresent(),
                INVALID);
    }
    /** 入力を検証してから正規化する。 */
    public static Result<AlbumProfile> fromInput(@Nullable String caption, @Nullable List<Classification> entries) {
        return captionPolicy().verify(caption, String::strip)
                .flatMap(value -> entriesPolicy().verify(entries, list -> new AlbumProfile(value, list)));
    }
    @Override
    public boolean equivalentTo(AlbumProfile other) {
        return equals(other);
    }
}
