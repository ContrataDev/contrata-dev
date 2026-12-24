const form = document.querySelector("form");
const { password, confirmPassword } = form.elements;
const toggle = form.querySelector("button[type=button]");
toggle.hidden = false;
toggle.onclick = () => {
  const show = password.type === "password";
  password.type = show ? "text" : "password";
  if (confirmPassword) confirmPassword.type = password.type;
  toggle.textContent = show ? "Ocultar senha" : "Mostrar senha";
};

if (confirmPassword) {
  form.addEventListener("input", () => {
    confirmPassword.setCustomValidity(
      password.value === confirmPassword.value ? "" : "As senhas não coincidem."
    );
  });
}

const submit = form.querySelector("button[type=submit]");
form.addEventListener("submit", () => { submit.disabled = true; });
window.addEventListener("pageshow", () => { submit.disabled = false; });
