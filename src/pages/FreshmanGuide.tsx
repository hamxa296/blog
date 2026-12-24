import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useBlocker, useSearchParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { MobileFooter } from '../components/nav/MobileFooter';
import { useIsMobile } from '../hooks/useMediaQuery';
import { Footer } from '../components/nav/Footer';
import {
  subscribeGuideSections,
  updateGuideSection,
} from '../services/guideService';
import { trackActivity, logAdminAudit } from '../services/analyticsService';
import { friendlyError } from '../utils/errors';
import type {
  GuideEditForm,
  GuideSection,
  SocietyCategoryMap,
} from '../types/guide';
import { GuideEditModal } from '../components/guide/GuideEditModal';
import { GuideSectionDetail } from '../components/guide/GuideSectionDetail';
import { BentoGrid, BentoGridItem } from '../components/guide/BentoGrid';
import {
  BookOpen,
  Compass,
  Home,
  Map,
  Package,
  Users,
  Phone,
  Sparkles,
} from 'lucide-react';

import guide1 from '../assets/guide1.png';
import guide2 from '../assets/guide2new.png';
import guide3 from '../assets/guide3new.png';
import guide4 from '../assets/guide4.png';
import guide5 from '../assets/latest1.png';
import guide6 from '../assets/guide6new.png';
import guide7 from '../assets/guide7new.png';
import guide8 from '../assets/latest2.png';
import guide9 from '../assets/guide9.png';
import guide10 from '../assets/guide10new.png';
import guide11 from '../assets/guide11new.png';
import guide12 from '../assets/guide12.png';

const SECTION_ICONS: Record<string, React.ReactNode> = {
  'campus-map': <Map className="h-4 w-4" />,
  'dorm-room-info': <Home className="h-4 w-4" />,
  'what-to-pack': <Package className="h-4 w-4" />,
  'societies-events': <Users className="h-4 w-4" />,
  'important-contacts': <Phone className="h-4 w-4" />,
};

const SECTION_HEADERS = [
  guide1,
  guide2,
  guide3,
  guide4,
  guide5,
  guide6,
  guide7,
  guide8,
  guide9,
  guide10,
  guide11,
  guide12,
];

type ConnectionStatus = 'connecting' | 'connected' | 'error';

export const FreshmanGuide: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const [guideSections, setGuideSections] = useState<GuideSection[]>([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const expandedSection = searchParams.get('section');
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const isMobile = useIsMobile();

  const [editForm, setEditForm] = useState<GuideEditForm>({
    tag: '',
    shortDescription: '',
    fullContent: '',
    faqs: [],
    warnings: [],
  });

  const [hasPackingSessionChanges, setHasPackingSessionChanges] =
    useState(false);

  const [showExitModal, setShowExitModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    const timeoutId = window.setTimeout(() => {
      setConnectionStatus((prev) =>
        prev === 'connecting' ? 'error' : prev
      );
    }, 10000);

    try {
      unsubscribe = subscribeGuideSections(
        (sections) => {
          window.clearTimeout(timeoutId);
          setConnectionStatus('connected');
          setGuideSections(sections);
        },
        (err) => {
          window.clearTimeout(timeoutId);
          console.warn('Firestore listener error:', err);
          setConnectionStatus('error');
          setGuideSections([]);
        }
      );
    } catch (e) {
      window.clearTimeout(timeoutId);
      console.warn('Error setting up guide listener:', e);
      setConnectionStatus('error');
      setGuideSections([]);
    }

    return () => {
      window.clearTimeout(timeoutId);
      unsubscribe?.();
    };
  }, []);

  const societySubCategories = useMemo(
    (): SocietyCategoryMap | undefined => {
      const section = guideSections.find(
        (s) => s.id === 'societies-events'
      );

      if (
        !section?.fullContent ||
        typeof section.fullContent === 'string' ||
        Array.isArray(section.fullContent)
      ) {
        return undefined;
      }

      return section.fullContent as SocietyCategoryMap;
    },
    [guideSections]
  );

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      Boolean(
        user &&
          hasPackingSessionChanges &&
          currentLocation.pathname !== nextLocation.pathname
      )
  );

  useEffect(() => {
    if (blocker.state === 'blocked') {
      setShowExitModal(true);
    }
  }, [blocker.state]);

  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (user && hasPackingSessionChanges) {
        const message =
          'You have unsaved packing progress. Save before exiting?';

        e.preventDefault();
        e.returnValue = message;

        return message;
      }
    };

    window.addEventListener('beforeunload', beforeUnload);

    return () =>
      window.removeEventListener('beforeunload', beforeUnload);
  }, [user, hasPackingSessionChanges]);

  const handleTagClick = (sectionId: string) => {
    setSearchParams({ section: sectionId });
    trackActivity('guide_section', 'guide', `Viewed Guide: ${sectionId}`, `/guide?section=${sectionId}`, {
      section: sectionId,
    });
    window.setTimeout(() => {
      const element = document.getElementById(sectionId);

      if (element) {
        const header = document.querySelector('header');
        const headerHeight = header ? header.offsetHeight : 0;

        const y =
          element.getBoundingClientRect().top +
          window.scrollY -
          headerHeight -
          8;

        window.scrollTo({
          top: y,
          behavior: 'smooth',
        });
      }
    }, 100);
  };

  const handleBackClick = () => {
    if (window.history.length > 2) {
      navigate(-1);
    } else {
      navigate('/guide');
    }
  };

  const handleEditClick = (sectionId: string) => {
    const currentData = guideSections.find(
      (s) => s.id === sectionId
    );

    if (!currentData) return;

    setEditingSection(sectionId);

    const content =
      typeof currentData.fullContent === 'string'
        ? currentData.fullContent
        : JSON.stringify(currentData.fullContent, null, 2);

    setEditForm({
      tag: currentData.tag,
      shortDescription: currentData.shortDescription,
      fullContent: content,
      faqs: currentData.faqs ?? [],
      warnings: currentData.warnings ?? [],
    });
  };

  const handleSaveEdit = async () => {
    if (!editingSection) return;

    let updatedContent: GuideSection['fullContent'] =
      editForm.fullContent;

    if (
      editingSection === 'important-contacts' ||
      editingSection === 'societies-events'
    ) {
      try {
        updatedContent = JSON.parse(editForm.fullContent);
      } catch (e) {
        console.error(
          'Invalid JSON format for this section:',
          e
        );
        toast.error(
          "Not saved. This section's content has to be valid JSON. Check for a missing comma, quote or bracket."
        );
        return;
      }
    }

    try {
      await updateGuideSection(editingSection, {
        tag: editForm.tag,
        shortDescription: editForm.shortDescription,
        fullContent: updatedContent,
        faqs: editForm.faqs,
        warnings: editForm.warnings,
      });
    } catch (e) {
      console.error('Failed to save guide section:', e);
      toast.error(friendlyError(e, "Your changes weren't saved. Please try again."));
      return;
    }
    toast.success('Section saved.');

    logAdminAudit('Update Guide Section', 'guide', editingSection, {
      sectionTag: editForm.tag,
    });

    setEditingSection(null);
  };

  const handleFormChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;

    setEditForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleFaqChange = (
    index: number,
    field: 'question' | 'answer',
    value: string
  ) => {
    setEditForm((prev) => {
      const newFaqs = [...prev.faqs];

      newFaqs[index] = {
        ...newFaqs[index],
        [field]: value,
      };

      return {
        ...prev,
        faqs: newFaqs,
      };
    });
  };

  const handleAddFaq = () => {
    setEditForm((prev) => ({
      ...prev,
      faqs: [
        ...prev.faqs,
        {
          question: '',
          answer: '',
        },
      ],
    }));
  };

  const handleRemoveFaq = (index: number) => {
    setEditForm((prev) => ({
      ...prev,
      faqs: prev.faqs.filter((_, i) => i !== index),
    }));
  };

  const handleWarningChange = (
    index: number,
    value: string
  ) => {
    setEditForm((prev) => {
      const newWarnings = [...prev.warnings];

      newWarnings[index] = value;

      return {
        ...prev,
        warnings: newWarnings,
      };
    });
  };

  const handleAddWarning = () => {
    setEditForm((prev) => ({
      ...prev,
      warnings: [...prev.warnings, ''],
    }));
  };

  const handleRemoveWarning = (index: number) => {
    setEditForm((prev) => ({
      ...prev,
      warnings: prev.warnings.filter((_, i) => i !== index),
    }));
  };

  const handleConfirmSaveAndExit = useCallback(async () => {
    if (!user) return;

    setIsSaving(true);

    try {
      const packingProgress = (
        window as Window & {
          packingProgress?: {
            save: () => Promise<void>;
          };
        }
      ).packingProgress;

      if (packingProgress?.save) {
        await packingProgress.save();
      }

      setHasPackingSessionChanges(false);
      setShowExitModal(false);

      if (blocker.state === 'blocked') {
        blocker.proceed();
      }
    } finally {
      setIsSaving(false);
    }
  }, [user, blocker]);

  const handleLeaveWithoutSaving = () => {
    setShowExitModal(false);
    setHasPackingSessionChanges(false);

    if (blocker.state === 'blocked') {
      blocker.proceed();
    }
  };

  const handleStayOnPage = () => {
    setShowExitModal(false);

    if (blocker.state === 'blocked') {
      blocker.reset();
    }
  };

  return (
    <main className="relative z-10 min-h-[calc(100vh-88px)] pt-10 text-foreground">

      {/* =========================================================
          FIXED BACKGROUND
          Solid background color: #201e1c
          ========================================================= */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10"
        style={{ backgroundColor: '#201e1c' }}
      />

      {/* Page Content */}
      <div className="max-w-6xl mx-auto">

        <div className="mb-10 text-center sm:text-left">
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-muted-foreground mb-3">
            <Compass className="h-3.5 w-3.5" />
            Freshman Guide
          </div>

          <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight">
            Welcome to GIKI
          </h1>

          <p className="mt-3 text-muted-foreground max-w-2xl text-sm sm:text-base">
            Your ultimate resource for a smooth start — essential info,
            tips, and campus resources in one place.
          </p>
        </div>

        {connectionStatus === 'error' && (
          <div className="mb-6 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground flex items-center gap-2">
            <Sparkles className="h-4 w-4" />
            No internet connection — guide data unavailable
          </div>
        )}

        {expandedSection === null && (
          <>
            {guideSections.length > 0 ? (
              <BentoGrid>
                {guideSections.map((section, index) => (
                  <BentoGridItem
                    key={section.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleTagClick(section.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleTagClick(section.id);
                      }
                    }}
                    className={`cursor-pointer ${
                      index % 4 === 0 || index % 4 === 3
                        ? 'md:col-span-2'
                        : ''
                    }`}
                    title={section.tag}
                    description={section.shortDescription}
                    icon={
                      SECTION_ICONS[section.id] || (
                        <BookOpen className="h-4 w-4" />
                      )
                    }
                    header={
                      <img
                        src={
                          SECTION_HEADERS[
                            index % SECTION_HEADERS.length
                          ]
                        }
                        alt=""
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    }
                  />
                ))}
              </BentoGrid>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#111111]/80 backdrop-blur-xl p-10 text-center shadow-2xl my-6">
                {connectionStatus === 'connecting' ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <div className="relative w-12 h-12 mb-4 flex items-center justify-center">
                      <div className="absolute inset-0 rounded-full border-2 border-white/10" />
                      <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#fd4378] animate-spin" />
                      <Sparkles className="w-5 h-5 text-[#fd4378] animate-pulse" />
                    </div>
                    <p className="text-white font-semibold text-sm tracking-wider uppercase">
                      Loading Freshman Guide...
                    </p>
                    <p className="text-white/40 text-xs mt-1 font-mono">
                      Fetching campus info & resources
                    </p>
                  </div>
                ) : connectionStatus === 'error' ? (
                  <div className="py-6 px-4 text-center">
                    <h3 className="text-lg font-semibold mb-2 text-white">
                      Connection Error
                    </h3>

                    <p className="text-muted-foreground text-sm mb-6 max-w-sm mx-auto">
                      Unable to load the guide data. Please check your connection.
                    </p>

                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="rounded-full bg-white text-black hover:bg-white/90 px-6 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      Retry Connection
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <div className="relative w-10 h-10 mb-3 flex items-center justify-center">
                      <div className="absolute inset-0 rounded-full border-2 border-white/10" />
                      <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#fd4378] animate-spin" />
                    </div>
                    <p className="text-white/60 text-sm font-medium">
                      Loading guide sections...
                    </p>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {guideSections.map(
          (section) =>
            expandedSection === section.id && (
              <GuideSectionDetail
                key={section.id}
                section={section}
                isAdmin={isAdmin}
                onEdit={handleEditClick}
                societySubCategories={societySubCategories}
                onPackingSessionChange={
                  setHasPackingSessionChanges
                }
              />
            )
        )}

        {expandedSection !== null && (
          <div className="text-center mt-10">
            <button
              type="button"
              onClick={handleBackClick}
              className="rounded-lg border border-border bg-card px-6 py-3 text-sm font-medium hover:bg-secondary transition-colors"
            >
              ← Back to all sections
            </button>
          </div>
        )}
      </div>

      {showExitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-lg p-5 w-[90%] max-w-md shadow-xl">
            <h4 className="text-lg font-semibold mb-2">
              Save your progress?
            </h4>

            <p className="text-sm text-muted-foreground mb-4">
              You have changes in your packing list. Would you like to
              save before leaving?
            </p>

            <div className="flex gap-2 justify-end flex-wrap">
              <button
                type="button"
                onClick={handleStayOnPage}
                className="px-3 py-2 text-sm rounded-md bg-secondary text-secondary-foreground hover:opacity-90"
              >
                Stay
              </button>

              <button
                type="button"
                onClick={handleConfirmSaveAndExit}
                className="px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground"
                disabled={isSaving}
              >
                {isSaving ? 'Saving…' : 'Save & Leave'}
              </button>

              <button
                type="button"
                onClick={handleLeaveWithoutSaving}
                className="px-3 py-2 text-sm rounded-md border border-border hover:bg-secondary"
              >
                Leave without saving
              </button>
            </div>
          </div>
        </div>
      )}

      {editingSection && (
        <GuideEditModal
          editForm={editForm}
          editingSectionId={editingSection}
          onClose={() => setEditingSection(null)}
          onSave={handleSaveEdit}
          onFormChange={handleFormChange}
          onFaqChange={handleFaqChange}
          onAddFaq={handleAddFaq}
          onRemoveFaq={handleRemoveFaq}
          onWarningChange={handleWarningChange}
          onAddWarning={handleAddWarning}
          onRemoveWarning={handleRemoveWarning}
        />
      )}
      {!isMobile && (
        <div className="relative z-20">
          <Footer />
        </div>
      )}

      {isMobile && <MobileFooter />}
    </main>
  );
};
