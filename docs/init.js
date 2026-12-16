'use strict';
window.addEventListener('DOMContentLoaded', () => {
    window.SwaggerUIBundle({ url: '/openapi.json', dom_id: '#swagger-ui', supportedSubmitMethods: [], persistAuthorization: false, validatorUrl: null, presets: [window.SwaggerUIBundle.presets.apis] });
});
