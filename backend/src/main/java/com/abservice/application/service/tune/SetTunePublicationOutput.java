package com.abservice.application.service.tune;

import com.abservice.application.service.CommandService;

/** 公開切替の完了。 */
public record SetTunePublicationOutput(boolean published) implements CommandService.Output {
}
