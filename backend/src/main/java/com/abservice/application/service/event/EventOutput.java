package com.abservice.application.service.event;
import com.abservice.application.query.event.EventDetailView;
import com.abservice.application.service.CommandService;
/** Saved occurrence with its next revision. */
public record EventOutput(EventDetailView occurrence) implements CommandService.Output {
}
