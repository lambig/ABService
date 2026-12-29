package com.abservice.domain.model.aggregate.tune;

import java.util.regex.MatchResult;
import java.util.function.Predicate;
import java.util.Map;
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
                    + "M:(?:[1-9]|1[0-6])/(?:2|4|8|16)\\nL:1/(?<unit>2|4|8|16|32)\\n"
                    + "(?:Q:(?:[13]/(?:2|4|8|16)=)?[1-9][0-9]{0,2}\\n)?"
                    + "K:(?<root>[A-G])(?<sign>[#b]?)(?<mode>m|maj|min|dor|mix|lyd|phr|loc|aeo|ion|)\\n");
    /** 同じ主音の長調から、調号のシャープ数がいくつ変わるか。フラットは負で数える。 */
    private static final Map<String, Integer> MODE_OFFSET = Map.of(
            "maj",
            0,
            "ion",
            0,
            "lyd",
            1,
            "mix",
            -1,
            "dor",
            -2,
            "m",
            -3,
            "min",
            -3,
            "aeo",
            -3,
            "phr",
            -4,
            "loc",
            -5);
    /** 主音を半音上げ下げすると調号は五度圏を七つ移動する。 */
    private static final Map<String, Integer> ACCIDENTAL_OFFSET = Map.of(
            "#",
            7,
            "b",
            -7);
    /** 和音記号、臨時記号とオクターブを含む音符。 */
    private static final String NOTE = "(?:\"[A-G][#b]?[a-zA-Z0-9/#b+()-]{0,14}\")?"
            + "(?:\\^{1,2}|_{1,2}|=)?[a-gA-G](?:'{1,2}|,{1,2})?";
    /** 音符と休符に使える音価。 */
    private static final String DURATION = "(512|384|256|192|128|96|64|48|32|24|16|12|[1-468])?(/(?:16|2|4|8)?)?";
    /** 各音符・休符の音価を取り出す。 */
    private static final Pattern TIMED = Pattern.compile("(?:" + NOTE + "|z)" + DURATION);
    /** 単旋律、休符、小節線、反復だけで構成する一段。 */
    private static final Pattern STAFF = Pattern.compile(
            "(?:" + TIMED.pattern() + "|\\|\\]|\\|:|:\\||\\|| )++");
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
                () -> new ErrorResult("scoreAbc", "公開には表示できる代表譜が必要です。ABCのヘッダー（調号は7個まで）と旋律を確認してください。",
                        "INVALID_TUNE_SCORE"))
                .check(StringUtils.defaultString(abc));
    }

    private static boolean supported(String source) {
        return Optional.of(source)
                .filter(text -> text.length() <= 8192)
                .map(HEADER::matcher)
                .filter(Matcher::lookingAt)
                .filter(TuneScore::supportedKey)
                .filter(header -> source.length() > header.end())
                .filter(
                        header -> source.substring(header.end()).lines()
                                .allMatch(line -> staff(line, Integer.parseInt(header.group("unit")))))
                .isPresent();
    }

    /**
     * 五度圏で調号が7個を超えると、描画時に別の調として解釈される。
     *
     * @param header
     *            構文を確認したABCのヘッダー
     * @return 対応範囲の調号であればtrue
     */
    private static boolean supportedKey(Matcher header) {
        return Math.abs(
                "FCGDAEB".indexOf(header.group("root")) - 1
                        + ACCIDENTAL_OFFSET.getOrDefault(header.group("sign"), 0)
                        + MODE_OFFSET.getOrDefault(header.group("mode"), 0)) <= 7;
    }

    /**
     * 付点一つまでの音価を、全音符から64分音符までに制限する。
     *
     * @param note
     *            音符または休符
     * @param unit
     *            単位音長の分母
     * @return 描画できる音価ならtrue
     */
    private static boolean displayable(MatchResult note, int unit) {
        final int length = Optional.ofNullable(note.group(1))
                .map(Integer::parseInt)
                .orElse(1);
        return Optional.ofNullable(note.group(2))
                .map(
                        slash -> slash.length() == 1
                                ? 2
                                : Integer.parseInt(slash.substring(1)))
                .map(divisor -> unit * divisor)
                .or(() -> Optional.of(unit))
                .filter(value -> value >= length)
                .filter(value -> value <= length * 64)
                .isPresent();
    }

    private static boolean staff(String line, int unit) {
        return Optional.of(line)
                .filter(text -> text.length() <= 256)
                .filter(Predicate.not(text -> text.stripLeading().matches("[a-zA-Z]:.*")))
                .filter(STAFF.asMatchPredicate())
                .filter(text -> TIMED.matcher(text).results().allMatch(note -> displayable(note, unit)))
                .filter(PITCH.asPredicate())
                .isPresent();
    }
}
