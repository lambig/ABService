package com.abservice.application.query.distribution;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.query.QueryService;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.infrastructure.persistence.datasource.DistributionOccasionDataSource;
import com.abservice.infrastructure.persistence.datasource.AlbumDataSource;
import com.abservice.infrastructure.persistence.datasource.EventOccurrenceDataSource;
import com.abservice.infrastructure.persistence.entity.EventOccurrenceTableRecord;
import org.jspecify.annotations.Nullable;
import com.abservice.infrastructure.persistence.entity.DistributionOccasionTableRecord;
import com.abservice.infrastructure.persistence.entity.DistributionLineTableRecord;
import com.abservice.infrastructure.persistence.entity.AlbumTableRecord;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Map;
import java.util.Optional;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.AllArgsConstructor;

/**
 * Retrieves all conditions for admin editing, including inactive album
 * references.
 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND})
public class GetDistributionService implements QueryService<GetDistributionQuery, DistributionDetailView> {
    private final DistributionOccasionDataSource dataSource;
    private final AlbumDataSource albums;
    private final EventOccurrenceDataSource events;
    @Override
    @WithSession
    public Uni<DistributionDetailView> query(GetDistributionQuery query) {
        return Uni.createFrom()
                .item(
                        () -> DistributionOccasion.Id.fromInput(query.id())
                                .resolve(ValidationException::new))
                .flatMap(id -> dataSource.findByDomainId(id.value()))
                .onItem()
                .ifNull()
                .failWith(() -> EntityNotFoundException.of("Distribution", query.id()))
                .flatMap(this::detail);
    }
    private Uni<DistributionDetailView> detail(DistributionOccasionTableRecord occasion) {
        return Optional.ofNullable(occasion.getEventDomainId())
                .map(
                        id -> events.find("domainId", id)
                                .firstResult()
                                .map(EventOccurrenceTableRecord::getName)
                                .flatMap(name -> withLines(occasion, name)))
                .orElseGet(() -> withLines(occasion, null));
    }

    private Uni<DistributionDetailView> withLines(DistributionOccasionTableRecord occasion,
            @Nullable String eventName) {
        final var ids = occasion.getLines()
                .stream()
                .map(DistributionLineTableRecord::getActiveAlbumId)
                .map(Optional::ofNullable)
                .flatMap(Optional::stream)
                .toList();
        return ids.isEmpty()
                ? Uni.createFrom()
                        .item(
                                toView(
                                        occasion,
                                        eventName,
                                        Map.of()))
                : albums.find("domainId in ?1", ids)
                        .list()
                        .map(
                                values -> toView(
                                        occasion,
                                        eventName,
                                        values.stream()
                                                .collect(
                                                        Collectors.toUnmodifiableMap(
                                                                AlbumTableRecord::getDomainId,
                                                                Function.identity()))));
    }

    private static DistributionDetailView toView(DistributionOccasionTableRecord value,
            @Nullable String eventName,
            Map<String, AlbumTableRecord> albums) {
        return new DistributionDetailView(value.getDomainId(), value.getVersion(), value.getName(), value.getChannel(),
                value.getDistributor(), value.getRegion(), value.getStartsOn(), value.getEndsOn(), value.getStatus(),
                value.getEventDomainId(), eventName,
                value.getLines()
                        .stream()
                        .map(line -> lineView(line, albums))
                        .toList());
    }
    private static DistributionDetailView.Line lineView(DistributionLineTableRecord line,
            Map<String, AlbumTableRecord> albums) {
        final var album = Optional.ofNullable(line.getActiveAlbumId())
                .map(albums::get);
        return new DistributionDetailView.Line(line.getDomainId(), line.getAlbumId(),
                album.map(AlbumTableRecord::getTitle)
                        .orElse(null),
                album.map(value -> value.getPublishedAt() != null)
                        .orElse(null),
                Optional.ofNullable(line.getPriceAmount())
                        .map(
                                amount -> new DistributionDetailView.Price(amount,
                                        Objects.requireNonNull(line.getPriceCurrency())))
                        .orElse(null),
                line.getAcquisitionMethod(), line.getAlbumReferenceLostAt());
    }
}
