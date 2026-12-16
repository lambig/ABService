package com.abservice.presentation.rest.album.request;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.deser.std.StdDeserializer;
import java.io.IOException;
/** Rejects coercion at the JSON boundary. */
public final class AlbumRevisionDeserializer extends StdDeserializer<Integer> {
    public AlbumRevisionDeserializer() {
        super(Integer.class);
    }
    @Override
    public Integer deserialize(JsonParser parser,
            DeserializationContext context) throws IOException {
        return parser.hasToken(JsonToken.VALUE_NUMBER_INT)
                ? parser.getIntValue()
                : context.reportInputMismatch(
                        Integer.class,
                        "Expected an integer JSON number");
    }
}
