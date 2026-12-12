package com.abservice.presentation.rest.distribution.request;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.deser.std.StdDeserializer;
import java.io.IOException;
/** Rejects fractional, string and overflowing values at the JSON boundary. */
public final class DistributionIntegerDeserializer extends StdDeserializer<Integer> {
    public DistributionIntegerDeserializer() {
        super(Integer.class);
    }
    @Override
    public Integer deserialize(JsonParser parser, DeserializationContext context) throws IOException {
        return parser.hasToken(JsonToken.VALUE_NUMBER_INT)
                ? parser.getIntValue()
                : context.reportInputMismatch(Integer.class, "Expected an integer JSON number");
    }
}
