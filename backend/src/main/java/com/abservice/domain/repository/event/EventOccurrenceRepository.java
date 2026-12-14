package com.abservice.domain.repository.event;

import com.abservice.domain.model.aggregate.event.EventOccurrence;
import io.smallrye.mutiny.Uni;

/** 開催回と全日程を一つの編集世代で保存する。世代なし上書きや開催回の物理削除は提供しない。 */
public interface EventOccurrenceRepository {
    /** 新規登録。同じIDの再登録は失敗する。 */
    Uni<Revisioned> insert(EventOccurrence occurrence);
    /** 保存された開催回と全日程を取得する。未存在ならnull。 */
    Uni<Revisioned> findByIdWithRevision(EventOccurrence.Id id);
    /**
     * 日程だけの訂正でも開催回の世代を進める。未存在・世代不一致は競合とする。既存日程の省略を拒否し、部分更新を残さない。
     * 更新失敗は共有中のトランザクションも巻戻し対象にするため、再試行には新しいトランザクションを用いる。
     */
    Uni<Revisioned> update(EventOccurrence occurrence, Revision expectedRevision);
    /**
     * @param value
     *            保存時の編集世代。呼び出し元で増分を推測しない
     */
    record Revision(int value) {
    }
    /**
     * @param occurrence
     *            開催回
     * @param revision
     *            編集世代
     */
    record Revisioned(EventOccurrence occurrence, Revision revision) {
    }
}
