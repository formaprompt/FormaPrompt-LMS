import { Link, NavLink } from 'react-router-dom';
import {
  BookOpen, Building2, CalendarDays, ChevronDown, CircleHelp, ContactRound,
  History, Library, Menu, MessageSquareText, MonitorPlay, Newspaper, Palette,
  PanelsTopLeft, Scale, ShieldCheck, Sparkles, User, WandSparkles, Workflow, X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/useAuth';
import './Header.css';

const groups = [
  {
    id: 'navigation-formations',
    label: 'Formations',
    links: [
      { to: '/formation-ia-generative', label: 'IA Générative', icon: Sparkles },
      { to: '/formation-ia-generative-elearning', label: 'IA générative — e-learning', icon: MonitorPlay },
      { to: '/formation-ia-act-conformite', label: 'IA & AI Act', icon: Scale },
      { to: '/formation-prompt-engineering', label: 'Prompt Engineering', icon: MessageSquareText },
      { to: '/formation-agents-ia-workflows', label: 'Agents IA & Workflows', icon: Workflow },
      { to: '/formation-ia-creativite', label: 'IA et créativité', icon: Palette },
      { to: '/formation-bureautique', label: 'Bureautique', icon: PanelsTopLeft },
      { to: '/formation-organismes', label: 'Pour les OF', icon: Building2 },
    ],
  },
  {
    id: 'navigation-ressources',
    label: 'Ressources',
    links: [
      { to: '/blog', label: 'Blog', icon: Newspaper },
      { to: '/studio', label: 'Studio — outil gratuit', icon: WandSparkles },
      { to: '/guides', label: 'Guides pratiques', icon: Library },
      { to: '/guides/claude-guide-pratique', label: 'Guide Claude', icon: BookOpen },
      { to: '/guides/copilot-guide-pratique', label: 'Guide Microsoft Copilot', icon: BookOpen },
      { to: '/guides/gemini-guide-pratique', label: 'Guide Gemini', icon: BookOpen },
      { to: '/guide-gpt-6-codex', label: 'Guide GPT‑6, 6.1 et 6.2', icon: BookOpen },
      { to: '/guide-gpt-5-6-codex', label: 'Guide GPT‑5.6 (repère 2026)', icon: History },
    ],
  },
  {
    id: 'navigation-informations',
    label: 'Informations',
    links: [
      { to: '/disponibilites', label: 'Disponibilités', icon: CalendarDays },
      { to: '/a-propos', label: 'À propos', icon: ContactRound },
    ],
  },
];

function NavigationGroup({ id, label, links }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  return (
    <div className="dropdown" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
      <button ref={trigger} type="button" className="dropdown-title" aria-expanded={open}
        aria-controls={id} onClick={() => setOpen(!open)}>
        {label} <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div id={id} className="dropdown-content" hidden={!open}>
        {links.map(({ to, label: title, icon: Icon }) => (
          <NavLink key={to} to={to} end onClick={() => setOpen(false)}>
            <Icon size={18} aria-hidden="true" />{title}
          </NavLink>
        ))}
      </div>
    </div>
  );
}

function AccountLinks({ role }) {
  return (
    <>
      <NavLink className="header-help" to="/aide/bien-demarrer">
        <CircleHelp size={18} aria-hidden="true" />Aide
      </NavLink>
      {(role === 'admin' || role === 'employee') && (
        <NavLink className="header-admin" to="/admin">
          <ShieldCheck size={18} aria-hidden="true" />Admin
        </NavLink>
      )}
      <NavLink className="header-access" to="/dashboard">
        <User size={18} aria-hidden="true" />Espace apprenant
      </NavLink>
    </>
  );
}

export default function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuButton = useRef(null);
  const { user, role } = useAuth();

  useEffect(() => {
    if (!isMenuOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    const desktop = window.matchMedia('(min-width: 76rem)');
    const closeOnDesktop = () => { if (desktop.matches) setIsMenuOpen(false); };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    desktop.addEventListener('change', closeOnDesktop);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
      desktop.removeEventListener('change', closeOnDesktop);
    };
  }, [isMenuOpen]);

  return (
    <header className="header" onClick={(event) => {
      if (event.target.closest('a')) setIsMenuOpen(false);
    }}>
      <div className="header-container">
        <Link to="/" className="logo" aria-label="FormaPrompt — Accueil">
          <span className="logo-mark">
            <img src="/assets/logo-new.png" alt="" width="1536" height="1024" decoding="async" />
          </span>
          <span className="logo-wordmark">Forma<span>Prompt</span></span>
        </Link>

        {user && (
          <div className="mobile-header-actions">
            <AccountLinks role={role} />
          </div>
        )}
        <button
          ref={menuButton}
          type="button"
          className="mobile-menu-btn"
          aria-label={isMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
          aria-expanded={isMenuOpen}
          aria-controls="primary-navigation"
          onClick={() => setIsMenuOpen(!isMenuOpen)}
        >
          {isMenuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          {isMenuOpen ? 'Fermer' : 'Menu'}
        </button>

        <nav aria-label="Navigation principale" id="primary-navigation" className={`nav ${isMenuOpen ? 'nav-open' : ''}`} onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== menuButton.current) setIsMenuOpen(false);
        }}>
          <NavLink to="/">Accueil</NavLink>
          <NavLink to="/diagnostic-ia">Diagnostic IA</NavLink>
          {groups.map(group => <NavigationGroup key={group.id} {...group} />)}
          <NavLink to="/contact">Contact</NavLink>
          {user ? (
            <div className="nav-account-actions">
              <AccountLinks role={role} />
            </div>
          ) : (
            <NavLink to="/login" className="nav-login header-access">
              <User size={18} aria-hidden="true" />Se connecter
            </NavLink>
          )}
        </nav>
      </div>
    </header>
  );
}
