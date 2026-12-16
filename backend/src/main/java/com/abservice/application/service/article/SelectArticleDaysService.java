package com.abservice.application.service.article;

import com.abservice.domain.repository.event.EventOccurrenceRepository;
import com.abservice.domain.model.aggregate.event.EventOccurrence;
import com.abservice.domain.model.aggregate.event.EventDay;
import com.abservice.domain.model.vo.distribution.DistributionStatus;
import java.util.Optional;
import com.abservice.domain.service.BusinessDateTimeProvider;
import com.abservice.domain.exception.BusinessRuleViolationException;
import java.util.stream.Collectors;
import com.abservice.application.exception.ConflictingEditException;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.repository.article.ArticleRepository;

import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;

import lombok.AllArgsConstructor;

import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository;

/** 記事で選択した頒布機会の、明示した日程だけを掲載する。 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class SelectArticleDaysService
        implements
            CommandService<SelectArticleDaysInput, ChangeArticleDistributionOutput> {
    private final ArticleRepository articleRepository;
    private final DistributionOccasionRepository distributions;
    private final EventOccurrenceRepository events;
    private final BusinessDateTimeProvider clock;

    @WithTransaction
    @Override
    public Uni<ChangeArticleDistributionOutput> execute(SelectArticleDaysInput input) {
        return input.asValidated(SelectArticleDaysInput::parsed)
                .flatMap(this::select);
    }
    private Uni<ChangeArticleDistributionOutput> select(SelectArticleDaysInput.Values target) {
        return articleRepository.findByIdWithRevision(target.articleId()).onItem().ifNull()
                .failWith(() -> EntityNotFoundException.of("Article", target.articleId().value()))
                .invoke(current -> requireReference(current, target))
                .chain(() -> validateDays(target))
                .chain(clock::now)
                .chain(
                        now -> articleRepository.replaceEventDays(
                                target.articleId(),
                                target.distributionId(),
                                target.days(),
                                now))
                .map(SelectArticleDaysService::toOutput);
    }
    private static void requireReference(ArticleRepository.Revisioned current, SelectArticleDaysInput.Values target) {
        Optional.of(current)
                .filter(row -> row.revision().value() == target.revision())
                .filter(row -> row.article().distributionIds().contains(target.distributionId()))
                .orElseThrow(() -> new ConflictingEditException("記事の編集世代または参照が変わりました"));
    }
    private Uni<Void> validateDays(SelectArticleDaysInput.Values target) {
        return target.days().isEmpty()
                ? Uni.createFrom().voidItem()
                : distributions.findByIdWithRevision(target.distributionId())
                        .map(
                                found -> Optional.ofNullable(found)
                                        .map(DistributionOccasionRepository.Revisioned::occasion)
                                        .filter(item -> item.status() instanceof DistributionStatus.Confirmed)
                                        .map(DistributionOccasion::eventId)
                                        .orElseThrow(SelectArticleDaysService::changed))
                        .flatMap(events::findByIdWithRevision)
                        .onItem().ifNull().failWith(SelectArticleDaysService::changed)
                        .invoke(current -> requireDays(current.occurrence(), target)).replaceWithVoid();
    }
    private static void requireDays(EventOccurrence occurrence, SelectArticleDaysInput.Values target) {
        Optional.of(
                occurrence.days().stream().filter(EventDay::listingRequested)
                        .filter(day -> day.date() != null)
                        .filter(day -> day.participation().allowsListing())
                        .map(EventDay::id).collect(Collectors.toUnmodifiableSet()))
                .filter(days -> days.containsAll(target.days())).orElseThrow(SelectArticleDaysService::changed);
    }
    private static BusinessRuleViolationException changed() {
        return new BusinessRuleViolationException("頒布機会または日程の掲載条件が変わりました");
    }
    private static ChangeArticleDistributionOutput toOutput(ArticleRepository.Revisioned saved) {
        return new ChangeArticleDistributionOutput(
                saved.article().id().value(),
                saved.revision().value(),
                saved.article().distributionIds().stream()
                        .map(DistributionOccasion.Id::value)
                        .sorted()
                        .toList());
    }
}
