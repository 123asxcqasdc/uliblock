import React from 'react';
import {connect} from 'react-redux';
import PropTypes from 'prop-types';
import {
  openLoadingProject,
  closeLoadingProject,
  openInvalidProjectModal
} from 'scratch-gui/src/reducers/modals';
import {
  requestProjectUpload,
  setProjectId,
  defaultProjectId,
  onFetchedProjectData,
  onLoadedProject,
  requestNewProject
} from 'scratch-gui/src/reducers/project-state';
import {
  setFileHandle,
  setUsername,
  setProjectError
} from 'scratch-gui/src/reducers/tw';
import {WrappedFileHandle} from './filesystem-api.js';
import {setStrings} from '../prompt/prompt.js';
import CommunityGalleryModal from './community-gallery-modal.jsx';
import {isUliLockBuffer, requestUlilockUnlock} from 'scratch-gui/src/lib/uli-ulilock';

let mountedOnce = false;

/**
 * @param {string} filename
 * @returns {string}
 */
const getDefaultProjectTitle = (filename) => {
  const match = filename.match(/([^/\\]+)\.(?:sb[2|3]?|ulilk)$/i);
  if (!match) return filename;
  return match[1];
};

const handleClickAddonSettings = (search) => {
  EditorPreload.openAddonSettings(typeof search === 'string' ? search : null);
};

const handleClickNewWindow = () => {
  EditorPreload.openNewWindow();
};

const handleClickPackager = () => {
  EditorPreload.openPackager();
};

const handleClickDesktopSettings = () => {
  EditorPreload.openDesktopSettings();
};

const handleClickPrivacy = () => {
  EditorPreload.openPrivacy();
};

const handleClickAbout = () => {
  EditorPreload.openAbout();
};

const handleClickDocumentation = () => {
  window.open('https://docs.turbowarp.org/');
};

const handleClickSourceCode = () => {
  window.open('https://github.com/123asxcqasdc/uliblock');
};

const securityManager = {
  // Everything not specified here falls back to the scratch-gui security manager

  // UliBlock: load extensions without confirmation dialog and allow unsandboxed mode
  canLoadExtensionFromProject: async () => true,
  getSandboxMode: () => 'unsandboxed',

  // Managed by Electron main process:
  canReadClipboard: () => true,
  canNotify: () => true,

  // Does not work in Electron:
  canGeolocate: () => false
};

const USERNAME_KEY = 'tw:username';
const DEFAULT_USERNAME = 'player';

const DesktopHOC = function (WrappedComponent) {
  class DesktopComponent extends React.Component {
    constructor (props) {
      super(props);
      this.state = {
        title: '',
        communityGalleryOpen: false
      };
      this.handleUpdateProjectTitle = this.handleUpdateProjectTitle.bind(this);
      this.handleRuntimeDisposed = this.handleRuntimeDisposed.bind(this);
      this.handleOpenCommunityGallery = this.handleOpenCommunityGallery.bind(this);
      this.handleCloseCommunityGallery = this.handleCloseCommunityGallery.bind(this);
      this.handleUlilockSaved = this.handleUlilockSaved.bind(this);

      // Changing locale always re-mounts this component
      const stateFromMain = EditorPreload.setLocale(this.props.locale);
      this.messages = stateFromMain.strings;
      setStrings({
        ok: this.messages['prompt.ok'],
        cancel: this.messages['prompt.cancel']
      });

      const storedUsername = localStorage.getItem(USERNAME_KEY);
      if (typeof storedUsername === 'string') {
        this.props.onSetReduxUsername(storedUsername);
      } else {
        this.props.onSetReduxUsername(DEFAULT_USERNAME);
      }
    }
    componentDidMount () {
      EditorPreload.setExportForPackager(() => this.props.vm.saveProjectSb3('arraybuffer')
        .then((buffer) => ({
          name: this.state.title,
          data: buffer
        })));

      this.props.vm.runtime.on('RUNTIME_DISPOSED', this.handleRuntimeDisposed);
      window.__ULIBLOCK_OPEN_COMMUNITY_GALLERY__ = this.handleOpenCommunityGallery;
      window.addEventListener('uliblock:ulilock-saved', this.handleUlilockSaved);

      // This component is re-mounted when the locale changes, but we only want to load
      // the initial project once.
      if (mountedOnce) {
        return;
      }
      mountedOnce = true;

      this.props.onLoadingStarted();
      (async () => {
        // Note that 0 is a valid ID and does mean there is a file open
        const id = await EditorPreload.getInitialFile();
        if (id === null) {
          this.props.onHasInitialProject(false, this.props.loadingState);
          this.props.onLoadingCompleted();
          return;
        }

        this.props.onHasInitialProject(true, this.props.loadingState);
        const {name, type, data} = await EditorPreload.getFile(id);

        let projectData = data;
        if (isUliLockBuffer(data)) {
          const unlocked = await requestUlilockUnlock({
            data,
            fileName: name,
            fileId: id
          });
          projectData = unlocked.data;
        }

        await this.props.vm.loadProject(projectData);
        this.props.onLoadingCompleted();
        this.props.onLoadedProject(this.props.loadingState, true);

        const title = getDefaultProjectTitle(name);
        if (title) {
          this.setState({
            title
          });
        }

        const lowerName = name.toLowerCase();
        if (type === 'file' && (lowerName.endsWith('.sb3') || lowerName.endsWith('.ulilk'))) {
          this.props.onSetFileHandle(new WrappedFileHandle(id, name));
        }
      })().catch(error => {
        if (error && error.name === 'AbortError') {
          this.props.onLoadingCompleted();
          this.props.onLoadedProject(this.props.loadingState, false);
          this.props.onHasInitialProject(false, this.props.loadingState);
          this.props.onRequestNewProject();
          return;
        }
        console.error(error);

        this.props.onShowErrorModal(error);
        this.props.onLoadingCompleted();
        this.props.onLoadedProject(this.props.loadingState, false);
        this.props.onHasInitialProject(false, this.props.loadingState);
        this.props.onRequestNewProject();
      });
    }
    componentDidUpdate (prevProps, prevState) {
      if (this.props.projectChanged !== prevProps.projectChanged) {
        EditorPreload.setChanged(this.props.projectChanged);
      }

      if (this.state.title !== prevState.title) {
        document.title = this.state.title;
      }

      if (this.props.fileHandle !== prevProps.fileHandle) {
        if (this.props.fileHandle) {
          EditorPreload.openedFile(this.props.fileHandle.id);
        } else {
          EditorPreload.closedFile();
        }
      }

      if (this.props.reduxUsername !== prevProps.reduxUsername) {
        localStorage.setItem(USERNAME_KEY, this.props.reduxUsername);
      }

      if (this.props.isFullScreen !== prevProps.isFullScreen) {
        EditorPreload.setIsFullScreen(this.props.isFullScreen);
      }
    }
    componentWillUnmount () {
      this.props.vm.runtime.off('RUNTIME_DISPOSED', this.handleRuntimeDisposed);
      window.removeEventListener('uliblock:ulilock-saved', this.handleUlilockSaved);
      if (window.__ULIBLOCK_OPEN_COMMUNITY_GALLERY__ === this.handleOpenCommunityGallery) {
        delete window.__ULIBLOCK_OPEN_COMMUNITY_GALLERY__;
      }
    }
    handleUlilockSaved (event) {
      const detail = event && event.detail;
      if (detail && detail.id && detail.name) {
        this.props.onSetFileHandle(new WrappedFileHandle(detail.id, detail.name));
        const title = getDefaultProjectTitle(detail.name);
        if (title) {
          this.setState({title});
        }
      }
    }
    handleOpenCommunityGallery () {
      this.setState({
        communityGalleryOpen: true
      });
    }
    handleCloseCommunityGallery () {
      this.setState({
        communityGalleryOpen: false
      });
    }
    handleRuntimeDisposed () {
      EditorPreload.dropPermissions();
    }
    handleUpdateProjectTitle (newTitle) {
      this.setState({
        title: newTitle
      });
    }
    render() {
      const {
        locale,
        loadingState,
        projectChanged,
        fileHandle,
        reduxUsername,
        onFetchedInitialProjectData,
        onHasInitialProject,
        onLoadedProject,
        onLoadingCompleted,
        onLoadingStarted,
        onRequestNewProject,
        onSetFileHandle,
        onSetReduxUsername,
        onShowErrorModal,
        vm,
        ...props
      } = this.props;
      return (
        <React.Fragment>
          <WrappedComponent
            projectTitle={this.state.title}
            onUpdateProjectTitle={this.handleUpdateProjectTitle}
            onClickAddonSettings={handleClickAddonSettings}
            onClickNewWindow={handleClickNewWindow}
            onClickPackager={handleClickPackager}
            onClickAbout={[
              {
                title: locale && locale.toLowerCase().startsWith('ru')
                  ? '🐌 Галерея расширений сообщества'
                  : '🐌 Community Extension Gallery',
                onClick: this.handleOpenCommunityGallery
              },
              {
                title: this.messages['in-app-about.desktop-settings'],
                onClick: handleClickDesktopSettings
              },
              {
                title: this.messages['in-app-about.documentation'],
                onClick: handleClickDocumentation
              },
              {
                title: this.messages['in-app-about.privacy'],
                onClick: handleClickPrivacy
              },
              {
                title: this.messages['in-app-about.about'],
                onClick: handleClickAbout
              },
              {
                title: this.messages['in-app-about.source-code'],
                onClick: handleClickSourceCode
              },
            ]}
            onClickDesktopSettings={handleClickDesktopSettings}
            securityManager={securityManager}
            {...props}
          />
          {this.state.communityGalleryOpen ? (
            <CommunityGalleryModal
              vm={vm}
              locale={locale}
              onClose={this.handleCloseCommunityGallery}
            />
          ) : null}
        </React.Fragment>
      );
    }
  }

  DesktopComponent.propTypes = {
    locale: PropTypes.string.isRequired,
    loadingState: PropTypes.string.isRequired,
    projectChanged: PropTypes.bool.isRequired,
    fileHandle: PropTypes.shape({
      id: PropTypes.string.isRequired
    }),
    isFullScreen: PropTypes.bool.isRequired,
    reduxUsername: PropTypes.string.isRequired,
    onFetchedInitialProjectData: PropTypes.func.isRequired,
    onHasInitialProject: PropTypes.func.isRequired,
    onLoadedProject: PropTypes.func.isRequired,
    onLoadingCompleted: PropTypes.func.isRequired,
    onLoadingStarted: PropTypes.func.isRequired,
    onRequestNewProject: PropTypes.func.isRequired,
    onSetFileHandle: PropTypes.func.isRequired,
    onSetReduxUsername: PropTypes.func.isRequired,
    onShowErrorModal: PropTypes.func.isRequired,
    vm: PropTypes.shape({
      loadProject: PropTypes.func.isRequired,
      runtime: PropTypes.shape({
        on: PropTypes.func.isRequired,
        off: PropTypes.func.isRequired
      }).isRequired
    }).isRequired
  };

  const mapStateToProps = state => ({
    locale: state.locales.locale,
    loadingState: state.scratchGui.projectState.loadingState,
    isFullScreen: state.scratchGui.mode.isFullScreen,
    projectChanged: state.scratchGui.projectChanged,
    fileHandle: state.scratchGui.tw.fileHandle,
    reduxUsername: state.scratchGui.tw.username,
    vm: state.scratchGui.vm
  });

  const mapDispatchToProps = dispatch => ({
    onLoadingStarted: () => dispatch(openLoadingProject()),
    onLoadingCompleted: () => dispatch(closeLoadingProject()),
    onHasInitialProject: (hasInitialProject, loadingState) => {
      if (hasInitialProject) {
        return dispatch(requestProjectUpload(loadingState));
      }
      return dispatch(setProjectId(defaultProjectId));
    },
    onFetchedInitialProjectData: (projectData, loadingState) => dispatch(onFetchedProjectData(projectData, loadingState)),
    onLoadedProject: (loadingState, loadSuccess) => {
      return dispatch(onLoadedProject(loadingState, /* canSave */ false, loadSuccess));
    },
    onRequestNewProject: () => dispatch(requestNewProject(false)),
    onSetFileHandle: fileHandle => dispatch(setFileHandle(fileHandle)),
    onSetReduxUsername: username => dispatch(setUsername(username)),
    onShowErrorModal: error => {
      dispatch(setProjectError(error));
      dispatch(openInvalidProjectModal());
    }
  });

  return connect(
    mapStateToProps,
    mapDispatchToProps
  )(DesktopComponent);
};

export default DesktopHOC;
