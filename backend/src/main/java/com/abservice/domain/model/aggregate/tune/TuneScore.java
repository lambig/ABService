package com.abservice.domain.model.aggregate.tune;

import java.util.regex.Matcher;
import java.util.Optional;
import com.abservice.domain.model.policy.Policy;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;
import org.jspecify.annotations.Nullable;

/** 代表譜に使える単旋律のABCだけを受け付ける。装飾用の指令や複数曲は対象外。 */
public final class TuneScore {
    /** 曲名と種別は任意。拍子、単位音長、調は省略しない。 */
    private static final Pattern HEADER = Pattern.compile(
            "\\A(?:X:[1-9][0-9]{0,5}\\n)?(?:T:[^\\p{Cntrl}<>%\\\\]{1,255}\\n)?"
                    + "(?:R:[\\p{L} 0-9-]{1,50}\\n)?"
                    + "M:(?:[1-9]|1[0-6])/(?:2|4|8|16)\\nL:1/(?:2|4|8|16|32)\\n"
                    + "(?:Q:(?:[1-9]/(?:2|4|8|16)=)?[1-9][0-9]{0,2}\\n)?"
                    + "K:(?:C|[A-G][#b]?)(?:m|maj|min|dor|mix|lyd|phr|loc|aeo|ion)?\\n");
    /** 和音記号、臨時記号とオクターブを含む音符。 */
    private static final String NOTE = "(?:\"[A-G][#b]?[a-zA-Z0-9/#b+()-]{0,14}\")?"
            + "(?:\\^{1,2}|_{1,2}|=)?[a-gA-G](?:'{1,2}|,{1,2})?";
    /** 音符と休符に使える音価。 */
    private static final String DURATION = "(?:1[0-6]|[1-9])?(?:/(?:16|2|4|8)?)?";
    /** 単旋律、休符、小節線、反復だけで構成する一段。 */
    private static final Pattern STAFF = Pattern.compile(
            "(?:(?:" + NOTE + "|z)" + DURATION + "|\\|\\]|\\|:|:\\||\\|| )++");
    /** 休符や小節線だけの行を除外する。 */
    private static final Pattern PITCH = Pattern.compile(NOTE);

    private TuneScore() {
    }

    /**
     * 未記入のまま下書きを保存できる。公開中の譜面を外すには先に取り下げる。
     *
     * @param abc
     *            代表譜の原文
     * @param published
     *            保存後の公開状態
     * @return 保存できる場合は成功、できない場合は入力エラー
     */
    public static Result<Boolean> validate(@Nullable String abc, boolean published) {
        return Policy.<String>of(
                value -> value.isEmpty()
                        ? Boolean.FALSE.equals(published)
                        : supported(value),
                () -> new ErrorResult("scoreAbc", "公開には表示できる代表譜が必要です。ABCのヘッダーと旋律を確認してください。",
                        "INVALID_TUNE_SCORE"))
                .check(StringUtils.defaultString(abc));
    }

    private static boolean supported(String source) {
        return Optional.of(source)
                .filter(text -> text.length() <= 8192)
                .map(HEADER::matcher)
                .filter(Matcher::lookingAt)
                .map(header -> source.substring(header.end()))
                .filter(StringUtils::isNotEmpty)
                .filter(body -> body.lines().allMatch(TuneScore::staff))
                .isPresent();
    }

    private static boolean staff(String line) {
        return Optional.of(line)
                .filter(text -> text.length() <= 256)
                .filter(STAFF.asMatchPredicate())
                .filter(PITCH.asPredicate())
                .isPresent();
    }
}
