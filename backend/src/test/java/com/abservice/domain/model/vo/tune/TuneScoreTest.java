package com.abservice.domain.model.vo.tune;

import org.junit.jupiter.api.DisplayName;
import static org.assertj.core.api.Assertions.assertThat;

import com.abservice.domain.model.aggregate.tune.TuneScore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class TuneScoreTest {
    private static final String HEADER = "X:1\nT:Test\nR:Reel\nM:4/4\nL:1/8\nQ:1/4=120\nK:Gdor\n";

    @DisplayName("下書きだけは代表譜なしで保存でき、単旋律と和音記号を公開できる")
    @Test
    void draftAndPublication() {
        assertThat(TuneScore.validate(null, false).resolve()).isTrue();
        assertThat(TuneScore.validate(null, true).errors()).hasSize(1);
        assertThat(TuneScore.validate(HEADER + "|: \"Gm\"GA_Bc d2 z2 | ^F2 G2 A4 :|\n", true).resolve()).isTrue();
    }

    @DisplayName("調号が七つの境界では旋法と主音の組合せを検査する")
    @ParameterizedTest
    @ValueSource(strings = {"Cb", "C#", "A#m", "Fblyd", "B#loc", "G#dor", "Dbmix"})
    void supportedKeys(String key) {
        assertThat(TuneScore.validate(HEADER.replace("Gdor", key) + "ABcd |", true).resolve()).isTrue();
    }

    @DisplayName("調号が七つを超えて別の調に化ける譜面は保存できない")
    @ParameterizedTest
    @ValueSource(strings = {"Fb", "B#", "G#maj", "Cbm", "D#mix", "Abphr"})
    void unsupportedKeys(String key) {
        assertThat(TuneScore.validate(HEADER.replace("Gdor", key) + "ABcd |", false).errors()).hasSize(1);
    }

    @DisplayName("単位音長が32分音符でも全音符と付点二分音符を保存できる")
    @ParameterizedTest
    @ValueSource(strings = {"D32 |]", "D24 E8 |]", "D384/16 E8 |]"})
    void thirtySecondUnit(String line) {
        assertThat(
                TuneScore.validate(
                        HEADER.replace("L:1/8", "L:1/32").replace("Q:1/4", "Q:3/4") + line,
                        true).resolve())
                .isTrue();
    }

    @DisplayName("音符のない段、未対応の命令、複数曲は公開できない")
    @ParameterizedTest
    @ValueSource(strings = {"", "  ", "z2 |", "xyz", "DEFG\nX:2\nK:C\nAB", "%%scale 0", "<script>", "A0", "C:| DEFG |",
            " C:|", "a:|", "D5 E3 |]", "D16", "D/16"})
    void rejectsUnrenderableScores(String body) {
        assertThat(TuneScore.validate(HEADER + body, true).errors()).hasSize(1);
    }
}
