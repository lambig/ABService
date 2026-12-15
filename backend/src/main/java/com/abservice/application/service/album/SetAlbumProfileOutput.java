package com.abservice.application.service.album;
import com.abservice.application.service.CommandService;
/** 保存後の世代。 */
public record SetAlbumProfileOutput(int revision) implements CommandService.Output {
}
