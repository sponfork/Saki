/** Credits shown on every page (the data licenses require attribution). */
export function SiteFooter() {
  return (
    <footer className="footer small muted">
      <span>
        Counter data: <a href="https://mlbbhub.com">mlbbhub.com</a> (ranked) · Pro data:{' '}
        <a href="https://liquipedia.net/mobilelegends">Liquipedia</a> (CC-BY-SA 3.0) · Team comp rules:{' '}
        <a href="https://www.youtube.com/watch?v=8I8pkqUY1kY">Lav</a>
      </span>
      <span>
        Privacy: no accounts, no cookies, no tracking. Your draft stays in this tab; it is only sent to our
        server to get suggestions (and to Groq, an AI provider, when you press Ask Saki). Fonts load from Google Fonts.
      </span>
      <span>Fan project. Not affiliated with Moonton. Mobile Legends: Bang Bang is a trademark of Moonton.</span>
    </footer>
  )
}
