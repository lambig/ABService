package com.abservice.application.service.article;

import com.abservice.application.service.CommandService;

/** 変更した記事と保存後の編集世代。 */
public record ChangeArticleMenuOutput(String articleId, int revision) implements CommandService.Output {
}
