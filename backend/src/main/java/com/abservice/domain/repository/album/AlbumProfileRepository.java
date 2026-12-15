package com.abservice.domain.repository.album;
import com.abservice.domain.model.aggregate.album.Album;
import com.abservice.domain.model.vo.album.AlbumProfile;
import io.smallrye.mutiny.Uni;
/** 編集権を取得したアルバムに分類とひとことをまとめて保存する。 */
public interface AlbumProfileRepository {
    /** @return 更新後の編集世代 */
    Uni<Integer> replace(
            Album.Id id,
            int revision,
            AlbumProfile profile);
}
