package com.abservice.application.query.event;
import com.abservice.application.query.QueryService;
/** 公開予定を日程順に取得する。 */
public record ListUpcomingEventsQuery() implements QueryService.Query {
}
