package com.abservice.application.service.article;

import com.abservice.application.exception.ConflictingEditException;
import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.exception.BusinessRuleViolationException;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.vo.article.ArticleType;
import com.abservice.domain.service.AlbumAccessService;
import com.abservice.domain.repository.article.ArticleRepository;
import com.abservice.domain.service.BusinessDateTimeProvider;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Optional;
import java.util.Set;
import lombok.AllArgsConstructor;

/** お品書きは記事の紹介作品や頒布条件を変更しない。 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND, Failure.CONFLICT})
public class ChangeArticleMenuService implements CommandService<ChangeArticleMenuInput, ChangeArticleMenuOutput> {
    private static final Set<ArticleType> EVENTS = Set.of(ArticleType.EVENT, ArticleType.ALBUM);
    private final ArticleRepository articles;
    private final AlbumAccessService albums;
    private final BusinessDateTimeProvider clock;

    @WithTransaction
    @Override
    public Uni<ChangeArticleMenuOutput> execute(ChangeArticleMenuInput input) {
        return input.asValidated(ChangeArticleMenuInput::parsed)
                .chain(ids -> change(ids, input.include()));
    }

    private Uni<ChangeArticleMenuOutput> change(SetArticleAlbumInput.Values ids, boolean include) {
        return albums.findExistingAndClaimReference(ids.albumId())
                .invoke(album -> requireAvailable(album, include))
                .chain(() -> articles.findByIdWithRevision(ids.articleId()))
                .onItem().ifNull().failWith(() -> EntityNotFoundException.of("Article", ids.articleId().value()))
                .invoke(row -> requireEvent(row, ids.revision()))
                .chain(clock::now)
                .chain(
                        now -> articles.changeMenuAlbum(
                                ids.articleId(),
                                ids.albumId(),
                                include,
                                now))
                .map(saved -> new ChangeArticleMenuOutput(ids.articleId().value(), saved.revision().value()));
    }

    private static void requireAvailable(Album album, boolean include) {
        Optional.of(album)
                .filter(
                        include
                                ? Album::isPublished
                                : ignored -> true)
                .orElseThrow(() -> new BusinessRuleViolationException("公開作品を選んでください"));
    }

    private static void requireEvent(ArticleRepository.Revisioned row, int revision) {
        Optional.of(row)
                .filter(item -> item.revision().value() == revision)
                .orElseThrow(() -> new ConflictingEditException("記事が更新されました"));
        Optional.of(row.article().articleType())
                .filter(EVENTS::contains)
                .orElseThrow(() -> new BusinessRuleViolationException("イベント参加記事を選んでください"));
    }
}
