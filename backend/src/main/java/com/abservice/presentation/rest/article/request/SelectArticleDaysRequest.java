package com.abservice.presentation.rest.article.request;
import org.jspecify.annotations.Nullable;
import java.util.List;
/** 全日を選ぶ場合も、画面で確認した日程のIDを列挙する。 */
public record SelectArticleDaysRequest(@Nullable Integer expectedRevision, @Nullable List<String> dayIds) {
}
