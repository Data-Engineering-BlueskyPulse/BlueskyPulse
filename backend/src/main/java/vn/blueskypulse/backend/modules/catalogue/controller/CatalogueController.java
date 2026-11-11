package vn.blueskypulse.backend.modules.catalogue.controller;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.blueskypulse.backend.modules.catalogue.dto.CatalogueDtos.*;
import vn.blueskypulse.backend.modules.catalogue.service.CatalogueService;
import vn.blueskypulse.backend.security.SessionPrincipal;

/** Items are disabled rather than deleted, so there is no DELETE. */
@RestController
@RequestMapping("/api/v1/catalogue")
public class CatalogueController {
  private final CatalogueService service;

  public CatalogueController(CatalogueService service) {
    this.service = service;
  }

  @GetMapping("/topics")
  public Items<Topic> topics(@AuthenticationPrincipal SessionPrincipal user) {
    return service.topics(user.id());
  }

  @PostMapping("/topics")
  @ResponseStatus(HttpStatus.CREATED)
  public Saved<Topic> createTopic(
      @AuthenticationPrincipal SessionPrincipal user, @RequestBody TopicWrite body) {
    return service.createTopic(user.id(), body);
  }

  @PutMapping("/topics/{topicId}")
  public Saved<Topic> updateTopic(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String topicId,
      @RequestBody TopicWrite body) {
    return service.updateTopic(user.id(), topicId, body);
  }

  @PutMapping("/topics/{topicId}/enabled")
  public Saved<Topic> setTopicEnabled(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String topicId,
      @RequestBody EnabledWrite body) {
    return service.setTopicEnabled(user.id(), topicId, body);
  }

  @GetMapping("/watchlists")
  public Items<Watchlist> watchlists(@AuthenticationPrincipal SessionPrincipal user) {
    return service.watchlists(user.id());
  }

  @PostMapping("/watchlists")
  @ResponseStatus(HttpStatus.CREATED)
  public Saved<Watchlist> createWatchlist(
      @AuthenticationPrincipal SessionPrincipal user, @RequestBody WatchlistWrite body) {
    return service.createWatchlist(user.id(), body);
  }

  @PutMapping("/watchlists/{watchlistId}")
  public Saved<Watchlist> updateWatchlist(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String watchlistId,
      @RequestBody WatchlistWrite body) {
    return service.updateWatchlist(user.id(), watchlistId, body);
  }

  @PutMapping("/watchlists/{watchlistId}/enabled")
  public Saved<Watchlist> setWatchlistEnabled(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String watchlistId,
      @RequestBody EnabledWrite body) {
    return service.setWatchlistEnabled(user.id(), watchlistId, body);
  }

  @GetMapping("/hashtags")
  public Items<TrackedHashtag> hashtags(@AuthenticationPrincipal SessionPrincipal user) {
    return service.hashtags(user.id());
  }

  @PostMapping("/hashtags")
  @ResponseStatus(HttpStatus.CREATED)
  public Saved<TrackedHashtag> trackHashtag(
      @AuthenticationPrincipal SessionPrincipal user, @RequestBody HashtagWrite body) {
    return service.trackHashtag(user.id(), body);
  }

  @PutMapping("/hashtags/{hashtag}/enabled")
  public Saved<TrackedHashtag> setHashtagEnabled(
      @AuthenticationPrincipal SessionPrincipal user,
      @PathVariable String hashtag,
      @RequestBody EnabledWrite body) {
    return service.setHashtagEnabled(user.id(), hashtag, body);
  }
}
