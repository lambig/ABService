package com.abservice.presentation.rest.event.request;
import org.jspecify.annotations.Nullable;
/** Unvalidated name input. */
public record CreateEventRequest(@Nullable String name) {
}
