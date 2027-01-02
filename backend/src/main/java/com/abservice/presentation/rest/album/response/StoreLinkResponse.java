package com.abservice.presentation.rest.album.response;

/**
 * 公開する頒布先。
 *
 * @param label
 *            表示名
 * @param url
 *            頒布ページ
 */
public record StoreLinkResponse(String label, String url) {
}
