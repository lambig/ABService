package com.abservice.application.query.distribution;

import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.query.QueryService;
import com.abservice.domain.exception.EntityNotFoundException;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import com.abservice.infrastructure.persistence.datasource.MenuDataSource;
import io.quarkus.hibernate.reactive.panache.common.WithSession;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Currency;
import java.util.Optional;
import java.util.regex.Pattern;
import lombok.AllArgsConstructor;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/** 公開作品と直接紹介記事から、管理画面のお品書き用に現在の候補を取り出す。 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.NOT_FOUND})
public class GetMenuService implements QueryService<GetDistributionQuery, MenuView> {
    /** JavaScriptのtrimと同じ空白集合。区切り文字、タブから復帰まで、BOMを除く文字を探す。 */
    private static final Pattern VISIBLE = Pattern.compile("[^\\p{Z}\\x09-\\x0D\\x{FEFF}]");
    private final MenuDataSource menus;
    @ConfigProperty(name = "abservice.assets.public-base-path")
    private final String assetBasePath;

    @Override
    @WithSession
    public Uni<MenuView> query(GetDistributionQuery query) {
        return Uni.createFrom()
                .item(
                        () -> DistributionOccasion.Id.fromInput(query.id())
                                .resolve(ValidationException::new))
                .flatMap(id -> menus.find(id.value()))
                .onItem().ifNull()
                .failWith(() -> EntityNotFoundException.of("Distribution", query.id()))
                .map(this::menu);
    }

    private MenuView menu(MenuDataSource.Snapshot value) {
        return new MenuView(
                value.id(),
                value.revision(),
                value.status(),
                value.name(),
                value.distributor(),
                value.eventId(),
                value.eventRevision(),
                value.eventName(),
                value.days().stream().map(GetMenuService::day).toList(),
                value.lines().stream().map(this::menuLine).toList());
    }

    private static MenuView.Day day(MenuDataSource.Day day) {
        return new MenuView.Day(
                day.id(),
                day.occursOn(),
                day.spaceNumber());
    }

    private MenuView.Line menuLine(MenuDataSource.Line line) {
        return new MenuView.Line(
                line.id(),
                line.albumId(),
                line.title(),
                line.albumRevision(), line.caption(),
                line.classifications().stream().map(c -> new MenuView.Entry(c.kind(), c.source())).toList(),
                Optional.ofNullable(line.coverImageKey())
                        .map(key -> assetBasePath + "/" + key)
                        .orElse(null),
                line.coverSha256(),
                line.amount(),
                line.currencyCode(),
                Optional.ofNullable(line.currencyCode())
                        .map(Currency::getInstance)
                        .map(Currency::getDefaultFractionDigits)
                        .orElse(null),
                line.acquisitionMethod(),
                line.intros().stream().filter(item -> VISIBLE.matcher(item.introShort()).find())
                        .map(GetMenuService::intro).toList());
    }

    private static MenuView.Intro intro(MenuDataSource.Intro intro) {
        return new MenuView.Intro(
                intro.articleId(),
                intro.revision(),
                intro.title(),
                intro.introShort());
    }
}
