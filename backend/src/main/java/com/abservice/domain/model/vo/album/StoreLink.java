package com.abservice.domain.model.vo.album;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.Optional;
import java.util.function.Function;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;
import org.jspecify.annotations.Nullable;

/**
 * 作品の頒布を扱う外部のページ。埋め込み用の外部音源とは独立して扱う。
 *
 * @param label
 *            公開ページでの頒布先名
 * @param url
 *            頒布先のHTTPS URL
 */
public record StoreLink(String label, String url) implements ValueObject<StoreLink> {
    /** 1行で表示できる頒布先名 */
    private static final Pattern NAME = Pattern.compile("[^\\p{Cc}]{1,100}");
    /** ドメイン名の各ラベル */
    private static final String HOST_LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
    /** 認証情報やバックスラッシュを含まない外部の頒布ページ */
    private static final Pattern HTTPS = Pattern.compile(
            "https://(?=.{1,253}(?:[/?#]|$))(?:" + HOST_LABEL + "\\.)++[a-z][a-z0-9-]{0,61}[a-z0-9]"
                    + "(?:[/?#][^\\s\\p{Z}\\x{FEFF}\\p{Cc}\\\\<>\" ]*)?",
            Pattern.CASE_INSENSITIVE);

    /** 保存値を復元する。 */
    public StoreLink {
        namePolicy().verify(label, Function.identity())
                .resolve(Policy::illegalArgument);
        urlPolicy().verify(url, Function.identity())
                .resolve(Policy::illegalArgument);
    }

    /**
     * 入力された頒布先を検証する。
     *
     * @param label
     *            表示名
     * @param url
     *            頒布ページ
     * @return 検証結果
     */
    public static Result<StoreLink> fromInput(@Nullable String label, @Nullable String url) {
        return Result.zip(
                namePolicy().verify(StringUtils.stripToEmpty(label), Function.identity()),
                urlPolicy().verify(normalizeUrl(url), Function.identity()),
                StoreLink::new);
    }

    private static String normalizeUrl(@Nullable String url) {
        return StringUtils.stripToEmpty(url)
                .replaceFirst("(?i)^(https://[a-z0-9.-]+):443(?=[/?#]|$)", "$1");
    }

    private static Policy<String> namePolicy() {
        return Policy.of(
                value -> Optional.ofNullable(value)
                        .filter(StringUtils::isNotBlank)
                        .filter(NAME.asMatchPredicate())
                        .isPresent(),
                new ErrorResult(
                        "label",
                        "頒布先名を100文字以内で入力してください",
                        "STORE_LINK_LABEL_INVALID"));
    }

    private static Policy<String> urlPolicy() {
        return Policy.of(
                value -> Optional.ofNullable(value)
                        .filter(text -> text.length() <= 2048)
                        .filter(HTTPS.asMatchPredicate())
                        .isPresent(),
                new ErrorResult(
                        "url",
                        "頒布ページのHTTPS URLを2048文字以内で入力してください。空白・認証情報・標準以外のポートは使えません",
                        "STORE_LINK_URL_INVALID"));
    }

    @Override
    public boolean equivalentTo(StoreLink other) {
        return equals(other);
    }
}
