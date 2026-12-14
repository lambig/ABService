package com.abservice.infrastructure.persistence.mapper;

import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.aggregate.distribution.DistributionLine;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.model.vo.distribution.AcquisitionMethod;
import com.abservice.domain.model.vo.distribution.DistributionContext;
import com.abservice.domain.model.vo.distribution.DistributionPrice;
import com.abservice.domain.model.vo.distribution.DistributionPeriod;
import com.abservice.domain.model.vo.time.BusinessDate;
import com.abservice.domain.model.vo.time.BusinessDateTime;
import com.abservice.domain.model.vo.distribution.DistributionStatus;
import com.abservice.infrastructure.persistence.entity.DistributionLineTableRecord;
import com.abservice.infrastructure.persistence.entity.DistributionOccasionTableRecord;
import java.util.Currency;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/** 頒布機会と永続化レコードの変換。 */
public final class DistributionOccasionMapper {
    private static final Map<String, DistributionStatus> STATUSES = Map.of(
            "DRAFT",
            new DistributionStatus.Draft(),
            "CONFIRMED",
            new DistributionStatus.Confirmed(),
            "CANCELLED",
            new DistributionStatus.Cancelled());

    private DistributionOccasionMapper() {
    }

    public static DistributionOccasion toDomain(DistributionOccasionTableRecord record) {
        return DistributionOccasion.reconstruct(
                new DistributionOccasion.Id(record.getDomainId()),
                Optional.ofNullable(record.getEventDomainId())
                        .map(EventOccurrence.Id::new)
                        .orElse(null),
                new DistributionContext(
                        record.getName(),
                        record.getChannel(),
                        record.getDistributor(),
                        record.getRegion(),
                        new DistributionPeriod(
                                Optional.ofNullable(record.getStartsOn())
                                        .map(BusinessDate::of)
                                        .orElse(null),
                                Optional.ofNullable(record.getEndsOn())
                                        .map(BusinessDate::of)
                                        .orElse(null))),
                Objects.requireNonNull(STATUSES.get(record.getStatus())),
                record.getLines()
                        .stream()
                        .map(DistributionOccasionMapper::toLine)
                        .toList());
    }

    private static DistributionLine toLine(DistributionLineTableRecord record) {
        return DistributionLine.reconstruct(
                new DistributionLine.Id(record.getDomainId()),
                new Album.Id(record.getAlbumId()),
                Optional.ofNullable(record.getPriceAmount())
                        .map(amount -> new DistributionPrice(amount, Currency.getInstance(record.getPriceCurrency())))
                        .orElse(null),
                Optional.ofNullable(record.getAcquisitionMethod())
                        .map(AcquisitionMethod::new)
                        .orElse(null),
                Optional.ofNullable(record.getAlbumReferenceLostAt())
                        .map(BusinessDateTime::of)
                        .orElse(null));
    }

    public static DistributionOccasionTableRecord copyContext(
            DistributionOccasionTableRecord target,
            DistributionOccasion source) {
        return target.setName(
                source.context()
                        .name())
                .setEventDomainId(
                        Optional.ofNullable(source.eventId())
                                .map(EventOccurrence.Id::value)
                                .orElse(null))
                .setChannel(
                        source.context()
                                .channel())
                .setDistributor(
                        source.context()
                                .distributor())
                .setRegion(
                        source.context()
                                .region())
                .setStartsOn(
                        Optional.ofNullable(source.context().period().startsOn())
                                .map(BusinessDate::asLocalDate)
                                .orElse(null))
                .setEndsOn(
                        Optional.ofNullable(source.context().period().endsOn())
                                .map(BusinessDate::asLocalDate)
                                .orElse(null))
                .setStatus(
                        STATUSES.entrySet()
                                .stream()
                                .filter(
                                        entry -> entry.getValue()
                                                .equals(source.status()))
                                .map(Map.Entry::getKey)
                                .findFirst()
                                .orElseThrow());
    }

    public static DistributionLineTableRecord copyLine(
            DistributionLineTableRecord target,
            DistributionLine source,
            int position) {
        return target.setDomainId(
                source.id()
                        .value())
                .setAlbumId(
                        source.albumId()
                                .value())
                .setActiveAlbumId(
                        source.hasActiveAlbumReference()
                                ? source.albumId().value()
                                : null)
                .setAlbumReferenceLostAt(
                        Optional.ofNullable(source.albumReferenceLostAt())
                                .map(BusinessDateTime::value)
                                .orElse(null))
                .setPosition(position)
                .setPriceAmount(
                        Optional.ofNullable(source.price())
                                .map(DistributionPrice::amount)
                                .orElse(null))
                .setPriceCurrency(
                        Optional.ofNullable(source.price())
                                .map(DistributionPrice::currency)
                                .map(Currency::getCurrencyCode)
                                .orElse(null))
                .setAcquisitionMethod(
                        Optional.ofNullable(source.acquisitionMethod())
                                .map(AcquisitionMethod::value)
                                .orElse(null));
    }
}
