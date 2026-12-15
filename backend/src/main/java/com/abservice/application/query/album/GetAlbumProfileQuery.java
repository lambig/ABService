package com.abservice.application.query.album;
import com.abservice.application.query.QueryService;
/** 管理用のアルバム分類照会。 */
public record GetAlbumProfileQuery(String id) implements QueryService.Query {
}
