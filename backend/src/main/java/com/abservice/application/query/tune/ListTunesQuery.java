package com.abservice.application.query.tune;

import com.abservice.application.query.QueryService;
import com.abservice.application.query.SortKeys;
import com.abservice.application.query.SortSpec;
import com.abservice.application.query.Audience;
import org.jspecify.annotations.Nullable;

/**
 * チューン一覧照会のクエリ（ページネーション付き）
 *
 * <p>
 * 要求元はRESTの経路で固定する。並び順の解決と検証は自身が {@link TuneSortKey} に照らして行う。
 * </p>
 *
 * @param page
 *            ページ番号（0始まり）
 * @param size
 *            1ページの件数
 * @param sort
 *            並び順のキー（nullable。未指定なら登録の新しい順）
 * @param direction
 *            並び順の向き（nullable。未指定ならキーごとの既定）
 */
public record ListTunesQuery(
        int page,
        int size,
        @Nullable String sort,
        @Nullable String direction,
        @Nullable String title,
        Audience audience) implements QueryService.Query {
    ListTunesQuery(
            int page,
            int size,
            @Nullable String sort,
            @Nullable String direction) {
        this(
                page,
                size,
                sort,
                direction,
                null,
                Audience.ADMIN);
    }

    private static final int DEFAULT_SIZE = 20;
    private static final int MAX_SIZE = 100;

    /** 既存の補正契約を保ち、照会前に並び順を検証する。 */
    ValidatedQuery asValidated() {
        return new ValidatedQuery(
                clampPage(page),
                clampSize(size),
                SortKeys.resolve(
                        TuneSortKey.values(),
                        sort,
                        direction,
                        audience));
    }

    record ValidatedQuery(
            int page,
            int size,
            SortSpec sort) {
    }

    private static int clampPage(int page) {
        return Math.max(page, 0);
    }

    private static int clampSize(int size) {
        return size < 1
                ? DEFAULT_SIZE
                : Math.min(size, MAX_SIZE);
    }
}
