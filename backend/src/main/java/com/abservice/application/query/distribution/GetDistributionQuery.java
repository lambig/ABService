package com.abservice.application.query.distribution;
import com.abservice.application.query.QueryService;
/** Admin detail identity. */
public record GetDistributionQuery(String id) implements QueryService.Query {
}
