package com.abservice.architecture;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static org.assertj.core.api.Assertions.assertThat;

import com.abservice.test.CleanDatabase;
import com.tngtech.archunit.ArchConfiguration;
import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import io.quarkus.test.junit.QuarkusTest;
import java.util.Arrays;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;

/**
 * 統合テストの規約のアーキテクチャ制約テスト
 *
 * <p>
 * 統合テストは1つのデータベースを共有する。各テストの前に空へ戻す仕掛け（{@link CleanDatabase}）を付け忘れたクラスがあると、そのクラスだけが
 * 他のテストの残したデータを含む母集団を見る（#252）。付け忘れを人の注意に委ねず、ここで落とす。
 * </p>
 */
class IntegrationTestConventionsArchTest {

    /**
     * {@code @QuarkusTest} のクラスは {@code @ExtendWith(CleanDatabase.class)} を付ける。
     */
    @Test
    void quarkusTestsShouldResetDatabase() {
        // This rule reads declared annotations only; dependency graphs are unnecessary.
        ArchConfiguration.withThreadLocalScope(configuration -> {
            configuration.setResolveMissingDependenciesFromClassPath(false);
            final var imported = new ClassFileImporter().importPackages("com.abservice");
            classes().that().areAnnotatedWith(QuarkusTest.class)
                    .should(resetDatabaseBeforeEachTest())
                    .as("@QuarkusTest のクラスは @ExtendWith(CleanDatabase.class) を付ける")
                    .check(imported);
        });
    }

    @Test
    void reportsEmptyAndMissingExtensionsTogether() {
        ArchConfiguration.withThreadLocalScope(configuration -> {
            configuration.setResolveMissingDependenciesFromClassPath(false);
            final var imported = new ClassFileImporter().importClasses(EmptyExtensions.class, MissingExtensions.class);
            final var violations = classes().should(resetDatabaseBeforeEachTest())
                    .evaluate(imported).getFailureReport().getDetails();
            assertThat(violations).containsExactlyInAnyOrder(
                    "%s に @ExtendWith(CleanDatabase.class) がありません".formatted(EmptyExtensions.class.getName()),
                    "%s に @ExtendWith(CleanDatabase.class) がありません"
                            .formatted(MissingExtensions.class.getName()));
        });
    }

    @ExtendWith({})
    private static final class EmptyExtensions {
    }

    private static final class MissingExtensions {
    }

    private static ArchCondition<JavaClass> resetDatabaseBeforeEachTest() {
        return new ArchCondition<>("@ExtendWith(CleanDatabase.class) を持つ") {
            @Override
            public void check(JavaClass item, ConditionEvents events) {
                events.add(
                        new SimpleConditionEvent(
                                item,
                                EXTENDED_WITH_CLEAN_DATABASE.test(item),
                                "%s に @ExtendWith(CleanDatabase.class) がありません".formatted(item.getName())));
            }
        };
    }

    /** {@code @ExtendWith} の値に {@link CleanDatabase} を含むか */
    private static final DescribedPredicate<JavaClass> EXTENDED_WITH_CLEAN_DATABASE = new DescribedPredicate<>(
            "@ExtendWith(CleanDatabase.class) を持つ") {
        @Override
        public boolean test(JavaClass item) {
            return item.tryGetAnnotationOfType(ExtendWith.class.getName())
                    .flatMap(annotation -> annotation.get("value"))
                    .map(
                            value -> Arrays.stream((JavaClass[]) value)
                                    .anyMatch(type -> type.isEquivalentTo(CleanDatabase.class)))
                    .orElse(false);
        }
    };
}
