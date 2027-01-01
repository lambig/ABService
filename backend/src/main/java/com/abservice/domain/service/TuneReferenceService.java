package com.abservice.domain.service;

import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.aggregate.album.TrackTune;
import com.abservice.domain.model.vo.album.TrackTuneTitle;
import com.abservice.domain.repository.tune.TuneRepository;
import com.abservice.domain.repository.tune.TuneRepository.TuneNames;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.exception.BusinessRuleViolationException;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;
import java.util.Map;
import java.util.Optional;
import java.util.List;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/** 作品を書き込む前に参照先を一括で確保し、別名もその曲のものか照合する。 */
@ApplicationScoped
@AllArgsConstructor
public class TuneReferenceService implements DomainService {
    private final TuneRepository tunes;

    public static boolean hasLinks(Album album) {
        return linked(album).size() > 0;
    }

    private static List<TrackTune> linked(Album album) {
        return album.getTracksSortedByTrackNo().stream()
                .flatMap(track -> track.getTunes().stream())
                .filter(row -> Objects.nonNull(row.tuneId())).toList();
    }

    public Uni<Names> claim(Album album) {
        final var rows = linked(album);
        final var ids = rows.stream().map(row -> Objects.requireNonNull(row.tuneId()).value()).distinct().sorted()
                .toList();
        return ids.isEmpty()
                ? Uni.createFrom().item(new Names(Map.of()))
                : tunes.claimForReference(ids)
                        .map(found -> checked(rows, found));
    }

    private static Names checked(List<TrackTune> rows, List<TuneNames> found) {
        final var names = new Names(
                found.stream().collect(Collectors.toUnmodifiableMap(TuneNames::id, Function.identity())));
        rows.forEach(names::title);
        return names;
    }

    public record Names(Map<String, TuneNames> tunes) {
        public @Nullable String title(TrackTune row) {
            return Optional.ofNullable(row.tuneId())
                    .map(id -> selected(id.value(), row.synonymId()))
                    .orElseGet(
                            () -> Optional.ofNullable(row.tuneTitle())
                                    .map(TrackTuneTitle::value)
                                    .orElse(null));
        }

        private String selected(String id, @Nullable String synonym) {
            final var master = Optional.ofNullable(tunes.get(id))
                    .orElseThrow(() -> EntityNotFoundException.of("Tune", id));
            return Objects.isNull(synonym)
                    ? master.title()
                    : Optional.ofNullable(master.synonyms().get(synonym))
                            .orElseThrow(() -> new BusinessRuleViolationException("選んだ別名がこの曲にありません。曲を選び直してください。"));
        }
    }
}
