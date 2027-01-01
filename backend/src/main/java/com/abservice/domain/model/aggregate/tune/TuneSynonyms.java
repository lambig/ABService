package com.abservice.domain.model.aggregate.tune;

import com.abservice.domain.model.EntityId;
import com.abservice.domain.model.vo.tune.TuneTitle;
import com.abservice.lib.ErrorResult;
import com.abservice.lib.Result;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;

/** 既存の別名は識別子で訂正し、新しい別名だけにUUIDを振る。旧形式での省略は削除と区別する。 */
public final class TuneSynonyms {
    private TuneSynonyms() {
    }

    public static Result<Map<String, String>> replace(Map<String, String> current,
            @Nullable Map<String, String> retained, @Nullable List<String> additions) {
        final var keep = Optional.ofNullable(retained)
                .orElse(current);
        return current.keySet().containsAll(keep.keySet())
                ? validated(
                        keep,
                        Optional.ofNullable(additions)
                                .orElse(List.of()))
                : Result.failure(
                        new ErrorResult(
                                "synonyms",
                                "この曲にない別名です",
                                "TUNE_SYNONYM_UNKNOWN"));
    }

    private static Result<Map<String, String>> validated(Map<String, String> keep, List<String> additions) {
        return Result.all(titles(keep, additions))
                .mapErrorFields(field -> "synonyms")
                .flatMap(
                        names -> checked(
                                keep,
                                additions,
                                names));
    }

    private static List<Result<TuneTitle>> titles(Map<String, String> keep, List<String> additions) {
        return Stream.concat(keep.values().stream(), additions.stream())
                .map(TuneTitle::fromInput).toList();
    }

    private static Result<Map<String, String>> checked(Map<String, String> keep, List<String> additions,
            List<TuneTitle> names) {
        return names.stream().map(TuneTitle::value).distinct().count() == names.size()
                ? Result.success(assigned(keep, additions))
                : Result.failure(
                        new ErrorResult(
                                "synonyms",
                                "同じ別名が複数あります",
                                "TUNE_SYNONYM_DUPLICATE"));
    }
    private static Map<String, String> assigned(Map<String, String> keep, List<String> additions) {
        return Stream.concat(
                keep.entrySet().stream(),
                additions.stream().map(title -> Map.entry(EntityId.generateUuidV7(), title)))
                .collect(Collectors.toUnmodifiableMap(Map.Entry::getKey, Map.Entry::getValue));
    }
}
