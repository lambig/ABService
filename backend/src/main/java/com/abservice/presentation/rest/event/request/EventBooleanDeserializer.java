package com.abservice.presentation.rest.event.request;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.deser.std.StdDeserializer;
import java.io.IOException;
import java.util.Set;
/** Rejects coercion at the JSON boundary. */
public final class EventBooleanDeserializer extends StdDeserializer<Boolean> {
    public EventBooleanDeserializer() {
        super(Boolean.class);
    }
    @Override
    public Boolean deserialize(JsonParser parser,
            DeserializationContext context) throws IOException {
        return Set.of(
                JsonToken.VALUE_TRUE,
                JsonToken.VALUE_FALSE)
                .contains(parser.currentToken())
                        ? parser.getBooleanValue()
                        : context.reportInputMismatch(
                                Boolean.class,
                                "Expected a JSON boolean");
    }
}
