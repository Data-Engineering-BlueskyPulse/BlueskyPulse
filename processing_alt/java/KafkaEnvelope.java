package vn.blueskypulse.processing;

import org.apache.flink.api.common.typeinfo.TypeInformation;
import org.apache.flink.api.common.typeinfo.Types;
import org.apache.flink.connector.kafka.source.reader.deserializer.KafkaRecordDeserializationSchema;
import org.apache.flink.kafka.shaded.org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.flink.kafka.shaded.org.apache.kafka.common.header.Header;
import org.apache.flink.shaded.jackson2.com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.flink.shaded.jackson2.com.fasterxml.jackson.databind.node.ArrayNode;
import org.apache.flink.shaded.jackson2.com.fasterxml.jackson.databind.node.ObjectNode;
import org.apache.flink.util.Collector;

import java.io.IOException;

/** Preserve Kafka metadata that the value-only PyFlink deserializer discards. */
public final class KafkaEnvelope implements KafkaRecordDeserializationSchema<String> {
    private static final ObjectMapper JSON = new ObjectMapper();

    @Override
    public void deserialize(ConsumerRecord<byte[], byte[]> record, Collector<String> output)
            throws IOException {
        ObjectNode envelope = JSON.createObjectNode();
        envelope.put("topic", record.topic());
        envelope.put("partition", record.partition());
        envelope.put("offset", record.offset());
        envelope.put("timestamp", record.timestamp());
        envelope.put("timestamp_type", record.timestampType().id);
        envelope.put("key", record.key());
        envelope.put("value", record.value());

        ArrayNode headers = envelope.putArray("headers");
        for (Header header : record.headers()) {
            headers.addObject().put("key", header.key()).put("value", header.value());
        }
        output.collect(JSON.writeValueAsString(envelope));
    }

    @Override
    public TypeInformation<String> getProducedType() {
        return Types.STRING;
    }
}
