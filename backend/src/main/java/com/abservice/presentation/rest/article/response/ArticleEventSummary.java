package com.abservice.presentation.rest.article.response;
import java.util.List;

/** 記事に掲載する催事名と日程。 */
public record ArticleEventSummary(String name, List<String> dates) {

}
