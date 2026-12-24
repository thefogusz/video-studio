import { captions, openFilm, splitWords, spring } from "./lib/film.js";

const film = await openFilm(), { tl, at } = film;

// Every position is a named time from timeline.json, never a typed number: a new voice take moves the picture with it.
// The first shot is there from the first frame: that frame is the picture a feed shows before the film plays.
for (const shot of film.data.shots.slice(1)) {
  const words = splitWords(document.querySelector(`#${shot.id} h1`));
  tl.from(words, { y: 70, opacity: 0, duration: .5, ease: "power3.out", stagger: .07 }, at(shot.id) + .05);
}
film.onFrame(t => { document.querySelector("#s1 h1").style.transform = `scale(${1 + .08 * spring(t - at("odd"), { damping: .5, settle: .6 })})`; });
captions(film, document.getElementById("cap"));
film.start();
