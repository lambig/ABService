package com.abservice.domain.repository.distribution;

import com.abservice.domain.model.aggregate.distribution.DistributionOccasion;
import io.smallrye.mutiny.Uni;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.vo.time.BusinessDateTime;

/**
 * 頒布機会全体を一つの編集世代で保存する。 新規登録と世代付きの更新を分け、世代を持たない上書きや物理削除を提供しない。
 * 取消も明細を保持した通常の更新として扱う。
 */
public interface DistributionOccasionRepository {
    /**
     * 新しい機会と全明細を登録する。同じIDの再登録は失敗する。
     *
     * @param occasion
     *            新規機会
     * @return 保存した機会と編集世代
     */
    Uni<Revisioned> insert(DistributionOccasion occasion);

    /**
     * 機会と全明細を取得する。
     *
     * @param id
     *            機会ID
     * @return 保存された状態と世代。未存在ならnull
     */
    Uni<Revisioned> findByIdWithRevision(DistributionOccasion.Id id);

    /**
     * 編集開始時の世代を条件に機会と全明細を更新する。 未存在または世代不一致は競合とし、部分更新を残さない。
     * 明細のみの変更でも世代を進める。世代の増分は呼び出し元で推測しない。
     *
     * @param occasion
     *            更新後の機会
     * @param expectedRevision
     *            編集開始時の世代
     * @return 保存された状態と更新後の世代
     */
    Uni<Revisioned> update(DistributionOccasion occasion, Revision expectedRevision);

    /**
     * 作品の編集権を取得済みの削除トランザクションで、全参照元の参照と世代を更新する。
     *
     * @param albumId
     *            削除対象の作品
     * @param now
     *            参照の失効日時
     * @return 全参照元の保存完了
     */
    Uni<Void> loseAlbumReferences(Album.Id albumId, BusinessDateTime now);

    /**
     * @param value
     *            保存時の編集世代
     */
    record Revision(int value) {
    }

    /**
     * @param occasion
     *            頒布機会
     * @param revision
     *            編集世代
     */
    record Revisioned(DistributionOccasion occasion, Revision revision) {
    }
}
