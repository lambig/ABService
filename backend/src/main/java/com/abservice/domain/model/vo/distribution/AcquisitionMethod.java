package com.abservice.domain.model.vo.distribution;

import com.abservice.domain.model.policy.Policy;
import com.abservice.domain.model.vo.ValueObject;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.function.Function;
import org.apache.commons.lang3.StringUtils;
import org.jspecify.annotations.Nullable;

/**
 * その機会で作品を入手する方法の記述。
 *
 * @param value
 *            入手方法。空白のみ不可、最大500文字
 */
public record AcquisitionMethod(String value) implements ValueObject<AcquisitionMethod> {

    /** 入手方法の記述を検証する。 */
    public AcquisitionMethod {
        policy()
                .verify(value, Function.identity())
                .resolve(Policy::illegalArgument);
    }

    /**
     * 内部値から入手方法を生成する。
     *
     * @param value
     *            入手方法
     * @return 検証済みの入手方法
     */
    public static AcquisitionMethod of(String value) {
        return new AcquisitionMethod(value);
    }

    /**
     * 外部入力を検証する。
     *
     * @param value
     *            入手方法
     * @return 検証結果
     */
    public static Result<AcquisitionMethod> fromInput(@Nullable String value) {
        return policy()
                .verify(value, AcquisitionMethod::new);
    }

    private static Policy<String> policy() {
        return Policy.all(
                Policy.of(
                        StringUtils::isNotBlank,
                        new ErrorResult(
                                "acquisitionMethod",
                                "Acquisition method is required",
                                "DISTRIBUTION_ACQUISITION_REQUIRED")),
                Policy.of(
                        value -> StringUtils.length(value) <= 500,
                        new ErrorResult(
                                "acquisitionMethod",
                                "Acquisition method exceeds 500 characters",
                                "DISTRIBUTION_ACQUISITION_TOO_LONG")));
    }

    @Override
    public boolean equivalentTo(AcquisitionMethod other) {
        return equals(other);
    }
}
