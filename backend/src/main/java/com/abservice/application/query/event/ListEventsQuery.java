package com.abservice.application.query.event;
import com.abservice.application.query.QueryService;
/** Admin page request, with the common zero-based pagination convention. */
public record ListEventsQuery(int page,
        int size) implements QueryService.Query {
}
