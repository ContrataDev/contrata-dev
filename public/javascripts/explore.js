const section = document.querySelector("#explorar");
const search = section.querySelector("input");
if (search) {
  const normalize = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const projects = Array.from(section.querySelectorAll(".project"), card => ({
    card,
    text: normalize(card.textContent),
  }));
  search.parentElement.hidden = false;
  search.addEventListener("input", () => {
    const query = normalize(search.value.trim());
    for (const { card, text } of projects) card.hidden = !text.includes(query);
    section.querySelector('[role="status"]').hidden = projects.some(({ card }) => !card.hidden);
  });
}
