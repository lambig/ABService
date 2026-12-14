package com.abservice.application.query.event;
import com.abservice.application.query.QueryService;
/** Admin occurrence identity. */
public record GetEventQuery(String id) implements QueryService.Query {
}
