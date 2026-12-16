package com.abservice.application.service.article;

import com.abservice.application.exception.ConflictingEditException;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.model.aggregate.article.Article;
import com.abservice.domain.repository.article.ArticleRepository;
import com.abservice.domain.service.BusinessDateTimeProvider;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Objects;
import lombok.AllArgsConstructor;

import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.domain.repository.distribution.DistributionOccasionRepository;

/**
 * 記事側だけに頒布機会のIDを記録する。草案や取消済みの機会にも言及できる。 公開記事からも機会や明細を公開せず、作品の直接参照を増減させない。
 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class ChangeArticleDistributionService
        implements
            CommandService<ChangeArticleDistributionInput, ChangeArticleDistributionOutput> {

    private final ArticleRepository articleRepository;
    private final DistributionOccasionRepository distributions;
    private final BusinessDateTimeProvider businessDateTimeProvider;

    @WithTransaction
    @Override
    public Uni<ChangeArticleDistributionOutput> execute(ChangeArticleDistributionInput input) {
        return input.asValidated(ChangeArticleDistributionInput::parsed)
                .flatMap(
                        valid -> findExisting(valid.articleId())
                                .map(claimed -> claimedAsOf(claimed, input))
                                .flatMap(article -> switch (input.operation()) {
                                    case ADD -> add(article, valid.distributionId());
                                    case REMOVE -> businessDateTimeProvider.now()
                                            .map(now -> article.removeDistribution(valid.distributionId(), now));
                                })
                                .flatMap(articleRepository::saveWithRevision)
                                .map(ChangeArticleDistributionService::toOutput));
    }

    private Uni<Article> add(Article article, DistributionOccasion.Id id) {
        return distributions.findByIdWithRevision(id)
                .onItem().ifNull()
                .failWith(() -> EntityNotFoundException.of("DistributionOccasion", id.value()))
                .chain(businessDateTimeProvider::now)
                .map(now -> article.addDistribution(id, now));
    }

    private Uni<ArticleRepository.Revisioned> findExisting(Article.Id id) {
        return articleRepository.findByIdWithRevision(id)
                .onItem().ifNull()
                .failWith(() -> EntityNotFoundException.of("Article", id.value()));
    }

    /**
     * 掴んだ行の世代が、編集を始めた時点と同じであることを確かめる。
     *
     * <p>
     * 違っていれば、この操作が持っている値は既に古い。届いた値を最新へ適用すると、間に入った保存を消すため拒む。
     * </p>
     */
    private static Article claimedAsOf(ArticleRepository.Revisioned claimed, ChangeArticleDistributionInput input) {
        return Objects.equals(claimed.revision().value(), input.expectedRevision())
                ? claimed.article()
                : conflicting(claimed);
    }

    private static Article conflicting(ArticleRepository.Revisioned claimed) {
        throw new ConflictingEditException(
                "記事 %s は編集を始めた後に更新されています".formatted(claimed.article().id().value()));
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
