package com.abservice.domain.model.vo.album;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Objects;
import java.util.Optional;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;

/**
 * 作品内で共有する見出し。番号は同名の別のまとまりを区別するためだけに使い、曲順には使わない。
 *
 * @param key
 *            作品内の識別子
 * @param title
 *            見出し
 */
public record TrackSection(Integer key, String title) implements ValueObject<TrackSection> {

    /** 管理画面で trim 後に空になる見出しを保存しない。 */
    private static final Pattern VISIBLE = Pattern.compile("[^\\p{Z}\\p{javaWhitespace}\\x{FEFF}]");

    public TrackSection {
        keyPolicy().verify(key, Objects::requireNonNull)
                .resolve(Policy::illegalArgument);
        titlePolicy().verify(title, Objects::requireNonNull)
                .resolve(Policy::illegalArgument);
    }

    /** 両方を省いた行だけが見出しなし。片方だけの指定で所属を消さない。 */
    public static Result<Optional<TrackSection>> fromInput(@Nullable Integer key, @Nullable String title) {
        return Stream.of(key, title)
                .allMatch(Objects::isNull)
                        ? Result.success(Optional.empty())
                        : Result.zip(
                                keyPolicy().verify(key, Objects::requireNonNull),
                                titlePolicy().verify(title, Objects::requireNonNull),
                                (id, name) -> Optional.of(new TrackSection(id, name)));
    }

    private static Policy<Integer> keyPolicy() {
        return Policy.of(
                value -> Optional.ofNullable(value)
                        .filter(number -> number > 0)
                        .isPresent(),
                () -> new ErrorResult(
                        "sectionKey",
                        "見出しの識別子には正の整数を指定してください",
                        "TRACK_SECTION_KEY_INVALID"));
    }

    private static Policy<String> titlePolicy() {
        return Policy.of(
                value -> Optional.ofNullable(value)
                        .filter(text -> VISIBLE.matcher(text).find())
                        .filter(text -> text.length() <= 255)
                        .isPresent(),
                () -> new ErrorResult(
                        "sectionTitle",
                        "見出しを255文字以内で入力してください",
                        "TRACK_SECTION_TITLE_INVALID"));
    }

    @Override
    public boolean equivalentTo(TrackSection other) {
        return equals(other);
    }
}
