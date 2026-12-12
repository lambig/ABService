package com.abservice.application.query.distribution;
import com.abservice.application.query.QueryService;
/** Admin page request, with the common zero-based pagination convention. */
public record ListDistributionsQuery(int page, int size) implements QueryService.Query {
}
