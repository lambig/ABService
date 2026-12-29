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

    @DisplayName("音符のない段、未対応の命令、複数曲は公開できない")
    @ParameterizedTest
    @ValueSource(strings = {"", "  ", "z2 |", "xyz", "DEFG\nX:2\nK:C\nAB", "%%scale 0", "<script>", "A0"})
    void rejectsUnrenderableScores(String body) {
        assertThat(TuneScore.validate(HEADER + body, true).errors()).hasSize(1);
    }
}
