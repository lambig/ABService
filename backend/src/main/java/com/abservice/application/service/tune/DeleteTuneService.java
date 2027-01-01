package com.abservice.application.service.tune;

import com.abservice.application.exception.Failure;
import com.abservice.application.exception.FailureContract;
import com.abservice.application.service.CommandService;
import com.abservice.domain.exception.ValidationException;
import com.abservice.domain.repository.tune.TuneRepository;
import com.abservice.domain.service.TuneDeletionService;
import io.quarkus.hibernate.reactive.panache.common.WithTransaction;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;
import lombok.AllArgsConstructor;

/**
 * チューン削除コマンドサービス
 *
 * <p>
 * べき等な削除ユースケースです。削除済みの場合にも成功として扱い、確認後に更新された場合は競合を返します
 * （DELETEの一般的なべき等性に倣う）。ただしチューンIDの形式検証は行い、不正な形式は {@link ValidationException}
 * として扱います。
 * </p>
 *
 * <p>
 * トラックから参照されているチューンは削除できません。可否の判定は参照の有無に依存しチューン集約単体では
 * 決まらないため、{@link TuneDeletionService} が担います（違反は409）。
 * </p>
 */
@ApplicationScoped
@AllArgsConstructor
@FailureContract({Failure.VALIDATION, Failure.CONFLICT})
public class DeleteTuneService implements CommandService<DeleteTuneInput, DeleteTuneOutput> {

    private final TuneRepository tuneRepository;

    private final TuneDeletionService tuneDeletionService;

    @WithTransaction
    @Override
    public Uni<DeleteTuneOutput> execute(DeleteTuneInput input) {
        return input.asValidated(DeleteTuneInput::parsed)
                .call(tuneRepository::claimForDeletion)
                .flatMap(tuneDeletionService::deletable)
                .flatMap(id -> tuneRepository.deleteAtRevision(id, input.expectedRevision()))
                .replaceWith(new DeleteTuneOutput());
    }
}
