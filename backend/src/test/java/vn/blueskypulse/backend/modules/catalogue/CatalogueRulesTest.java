package vn.blueskypulse.backend.modules.catalogue;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.BinaryOperator;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.catalogue.service.CatalogueRules;

/**
 * The same cases run in processing (tests/test_catalogue_normalisation_contract.py); a rule the two
 * sides normalise differently would make the pipeline reject its catalogue snapshot.
 */
class CatalogueRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private static JsonNode cases() throws Exception {
    try (var stream = new ClassPathResource("catalogue-normalisation.json").getInputStream()) {
      return MAPPER.readTree(stream);
    }
  }

  private static String outcome(BinaryOperator<String> normalise, String input) {
    try {
      return normalise.apply("field", input);
    } catch (ApiException rejected) {
      assertThat(rejected.status()).isEqualTo(400);
      return null;
    }
  }

  private static void assertCases(JsonNode cases, BinaryOperator<String> normalise) {
    for (JsonNode example : cases) {
      String expected = example.get("expected").isNull() ? null : example.get("expected").asText();
      assertThat(outcome(normalise, example.get("input").asText()))
          .as("input <%s>", example.get("input").asText())
          .isEqualTo(expected);
    }
  }

  @Test
  void normalisesHashtagsKeywordsAndIdsLikeProcessing() throws Exception {
    JsonNode cases = cases();
    assertCases(cases.get("hashtags"), CatalogueRules::hashtag);
    assertCases(cases.get("keywords"), CatalogueRules::keyword);
    assertCases(cases.get("ids"), CatalogueRules::id);
  }

  @Test
  void storesRuleListsDeduplicatedAndSortedByCodePoint() throws Exception {
    JsonNode example = cases().get("sorted_keywords");
    var input = new ArrayList<String>();
    example.get("input").forEach(value -> input.add(value.asText()));
    var expected = new ArrayList<String>();
    example.get("expected").forEach(value -> expected.add(value.asText()));

    assertThat(CatalogueRules.keywords("keywords", input)).containsExactlyElementsOf(expected);
  }

  @Test
  void enforcesTheAppLimits() {
    assertThat(outcome(CatalogueRules::id, "a".repeat(64))).isNotNull();
    assertThat(outcome(CatalogueRules::id, "a".repeat(65))).isNull();
    assertThat(outcome(CatalogueRules::name, " ".repeat(3))).isNull();
    assertThat(outcome(CatalogueRules::name, "n".repeat(101))).isNull();
    assertThat(outcome(CatalogueRules::hashtag, "h".repeat(101))).isNull();
    assertThat(outcome(CatalogueRules::keyword, "k".repeat(257))).isNull();
    List<String> tooMany = Collections.nCopies(101, "same");
    assertThatThrownBy(() -> CatalogueRules.keywords("keywords", tooMany))
        .isInstanceOf(ApiException.class);
  }

  /** Runs where the repository is checked out; the Docker test image holds the backend only. */
  @Test
  void theBundledCasesAreTheSharedContractFile() throws Exception {
    Path shared = Path.of("..", "contracts", "catalogue-normalisation.json");
    if (!Files.exists(shared)) return;
    assertThat(cases()).isEqualTo(MAPPER.readTree(shared.toFile()));
  }
}
