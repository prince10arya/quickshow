import { Heart, Star, Clock, CalendarBlank, Ticket } from '@phosphor-icons/react';
import { useState, useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import timeFormat from "../lib/timeFormat";
import YouMayLike from "../components/YouMayLike";
import Loading from "../components/Loading";
import { useAppContext } from "./../context/AppContext";
import toast from "react-hot-toast";

const languageName = (code) => {
  if (!code) return null;
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code);
  } catch {
    return code.toUpperCase();
  }
};

const MovieDetails = () => {
  const { axios, user, shows, favoriteMovies, fetchFavouriteMovie } =
    useAppContext();

  const { id } = useParams();
  const [show, setShow] = useState(null);
  const getShow = async () => {
    try {
      const { data } = await axios.get(`/api/shows/${id}`);
      if (data.success) {
        setShow(data);
      }
    } catch (error) {
      console.error("Error while fetching movie details", error.message);
    }
  };

  const handleFavourite = async () => {
    try {
      if (!user) return toast.error("Please Login");

      const { data } = await axios.post("/api/user/update-favourite", { movieId: id });
      if (data.success) {
        await fetchFavouriteMovie();
        toast.success(data.message);
      }
    } catch (error) {
      console.error("error fetching favourite", error.message);
    }
  };

  useEffect(() => {
    getShow();
  }, [id]);

  if (!show) return <Loading />;

  const { movie } = show;
  const isFavourite = Boolean(favoriteMovies.find((m) => m._id === id));
  const language = languageName(movie.original_language);
  const cast = (movie.casts ?? []).filter((c) => c.primaryImage).slice(0, 12);

  return (
    <main className="relative isolate">
      {/* Poster-tinted backdrop */}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-[620px] overflow-hidden">
        <img src={movie.poster_path} alt="" className="h-full w-full scale-110 object-cover opacity-25 blur-3xl" />
        <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/40 via-zinc-950/70 to-zinc-950" />
      </div>

      <div className="page-gutter pb-8 pt-28 md:pt-36">
        <div className="flex flex-col gap-8 md:flex-row md:items-end md:gap-12">
          <img
            src={movie.poster_path}
            alt={`${movie.title} poster`}
            className="aspect-[2/3] w-56 shrink-0 rounded-2xl object-cover shadow-2xl shadow-black/60 ring-1 ring-white/10 max-md:mx-auto md:w-72"
          />

          <div className="flex min-w-0 flex-col">
            {language && (
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{language}</p>
            )}
            <h1 className="mt-2 text-balance text-4xl font-bold leading-tight tracking-tight md:text-5xl">
              {movie.title}
            </h1>

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-zinc-300">
              <span className="inline-flex items-center gap-1.5">
                <Star size={16} weight="fill" className="text-primary" />
                <span className="font-semibold text-white">{Number(movie.vote_average).toFixed(1)}</span>
                <span className="text-zinc-500">user rating</span>
              </span>
              {movie.runtime ? (
                <span className="inline-flex items-center gap-1.5">
                  <Clock size={16} className="text-zinc-500" /> {timeFormat(movie.runtime)}
                </span>
              ) : null}
              {movie.release_date && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarBlank size={16} className="text-zinc-500" /> {movie.release_date.split("-")[0]}
                </span>
              )}
            </div>

            {movie.genres?.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {movie.genres.map((g) => (
                  <li key={g} className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-zinc-300">
                    {g}
                  </li>
                ))}
              </ul>
            )}

            {movie.overview && (
              <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-zinc-400">{movie.overview}</p>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link to={`/movies/${id}/book`} onClick={() => window.scrollTo(0, 0)} className="btn-primary h-12 px-7 text-sm">
                <Ticket size={18} weight="bold" /> Buy tickets
              </Link>
              <button
                type="button"
                onClick={handleFavourite}
                aria-pressed={isFavourite}
                aria-label={isFavourite ? "Remove from favourites" : "Add to favourites"}
                title={isFavourite ? "Remove from favourites" : "Add to favourites"}
                className="grid h-12 w-12 place-items-center rounded-full border border-white/15 bg-white/5 text-primary transition-[background-color,transform] duration-150 hover:bg-white/10 active:scale-[0.94]"
              >
                <Heart size={22} weight={isFavourite ? "fill" : "regular"} />
              </button>
            </div>
          </div>
        </div>

        {cast.length > 0 && (
          <section className="mt-16">
            <h2 className="text-xl font-semibold tracking-tight">Cast</h2>
            <ul className="no-scrollbar -mx-6 mt-6 flex gap-5 overflow-x-auto px-6 pb-2 md:mx-0 md:px-0">
              {cast.map((c, index) => (
                <li key={index} className="w-20 shrink-0 text-center">
                  <img
                    src={c.primaryImage}
                    alt=""
                    loading="lazy"
                    className="mx-auto aspect-square w-20 rounded-full object-cover ring-1 ring-white/10"
                  />
                  <p className="mt-2.5 line-clamp-2 text-xs leading-snug text-zinc-300">{c.fullName}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="pt-20">
          <YouMayLike shows={shows} excludeId={id} />
        </div>
      </div>
    </main>
  );
};
export default MovieDetails;
